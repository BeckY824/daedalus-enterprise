/**
 * 230 单发图审后修：补取旧原件接上、富文本第 10 张起记「没存」、多图并行 + 总时限、回执话、挂附件占位、发卡失败时文字回执说清没挂上的。
 * 固定注入时钟与替身，名字全编造。
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => 开关.get("feishu-inbound") === true }));
vi.mock("next/headers", () => ({ cookies: async () => { throw new Error("请求已结束"); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/agent/run", async (原) => ({ ...(await 原<object>()), runAgent: async () => ({ proposals: [], text: "" }) }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({}) }));
vi.mock("@/lib/agent/paste-autofill", async (原) => ({ ...(await 原<object>()), 粘贴直写后续: async () => ({}) }));

import { 事件取文字, 补取单发原件, type 飞书接口 } from "@/packs/feishu/lib/feishu-extract";
import { 页上挑客户写入 } from "@/packs/feishu/lib/feishu-page-flow";
import { 处理入站消息 } from "@/packs/feishu/lib/feishu-direct";
import { 清回执记录 } from "@/packs/feishu/lib/feishu-receipt";
import { 直写功能键 } from "@/lib/agent/direct-write";
import { 挂附件们, 暂存附件们, type 挂依赖 } from "@/packs/feishu/lib/feishu-attach";
import type { Proposal } from "@/lib/agent/proposals";
import type { ApplyResult } from "@/app/(app)/dashboard/apply";
import type { SessionUser } from "@/lib/auth";

const 根 = fs.mkdtempSync(path.join(os.tmpdir(), "crm-1217a-"));
afterAll(async () => {
  fs.rmSync(根, { recursive: true, force: true });
  await prisma.$disconnect();
});
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const 事件 = (类型: string, 内容: object, id = "om_x1") => JSON.stringify({ event: { message: { message_id: id, message_type: 类型, content: JSON.stringify(内容) } } });
const 号我 = "ou_me";
let 我id = "";
let seq = 0;

beforeEach(async () => {
  清回执记录();
  await resetDb();
  开关.clear();
  开关.set("feishu-inbound", true);
  开关.set(直写功能键, true);
  fs.rmSync(根, { recursive: true, force: true });
  fs.mkdirSync(根, { recursive: true });
  我id = (await prisma.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x", feishuOpenId: 号我 } })).id;
});

const 图们 = (n: number) => ({ title: "", content: [Array.from({ length: n }, (_, i) => ({ tag: "img", image_key: `k${i + 1}` }))] });
const 环 = (接: 飞书接口, 现在?: () => number) => ({ 接口: 接, 识图: async () => null, 谁: async () => "我", 暂存: { 入站id: "inbound12345", 根 }, ...(现在 ? { 现在 } : {}) });

describe("2 富文本图多于 9 张", () => {
  it("第 10 张起写进没存，话说「一次最多留 9 张」", async () => {
    const 接: 飞书接口 = { 取消息: async () => [], 取资源: async () => PNG };
    const r = await 事件取文字(事件("post", { ...图们(11), content: [[{ tag: "text", text: "报价" }], ...图们(11).content] }), 环(接));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.单发附).toHaveLength(9);
    expect(r.没存?.filter((x) => x.原因.includes("一次最多留 9 张"))).toHaveLength(2);
  });
});

describe("5 富文本多图并行 + 总时限", () => {
  it("最多 3 路同时取", async () => {
    let 在 = 0, 峰 = 0;
    const 接: 飞书接口 = { 取消息: async () => [], 取资源: async () => { 在++; 峰 = Math.max(峰, 在); await new Promise((r) => setTimeout(r, 5)); 在--; return PNG; } };
    const r = await 补取单发原件(事件("post", 图们(9)), 环(接));
    expect(r?.附).toHaveLength(9);
    expect(峰).toBe(3);
  });
  it("整条消息 90 秒总时限：到点后没开始的不再取，写进没存", async () => {
    let 时 = 0;
    const 接: 飞书接口 = { 取消息: async () => [], 取资源: async () => { 时 += 40_000; return PNG; } };
    const r = await 补取单发原件(事件("post", 图们(9)), 环(接, () => 时));
    expect(r?.附).toHaveLength(3);
    expect(r?.没存).toHaveLength(6);
    expect(r?.没存[0].原因).toContain("时间");
  });
});

describe("1 旧单发图：网页挑客户写入走到底", () => {
  it("没有卡片态、没读出文字的旧图消息，挑客户后补取原件并挂上", async () => {
    const c = await prisma.customer.create({ data: { name: "示例甲科技公司", phone: "", salesOwnerId: 我id } });
    const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `old${++seq}`, senderExternalId: 号我, rawContent: 事件("image", { image_key: "k1" }), status: "draft", draftJson: JSON.stringify({ 文: "", 卡: null, 候选: [], 原因: "图里没认出文字" }) } });
    const 存了: string[] = [];
    const 挂依赖 = async (): Promise<挂依赖> => ({ 认权: async () => null, 已有: async () => 0, 存: async (x) => { 存了.push(x.name); return { id: `a${存了.length}` }; } });
    const 我 = { id: 我id, name: "becky", email: "me", role: "SALES", title: "", avatar: null } as SessionUser;
    let 跟进 = "";
    const 写卡 = async (卡: Proposal): Promise<ApplyResult> => {
      const f = await prisma.followUp.create({ data: { customerId: c.id, ownerId: 我id, type: "OTHER", title: "微信", content: "x" } });
      跟进 = f.id;
      return { ok: true, message: "已记", 撤销: { kind: "add_followup", customerId: (卡 as { customerId: string }).customerId, id: f.id } };
    };
    const r = await 页上挑客户写入(我, 行.id, c.id, { 写卡, 卡: { 暂存根: 根, 接口: { 取消息: async () => [], 取资源: async () => PNG }, 挂依赖, 更新卡: async () => {} } });
    expect(r.ok).toBe(true);
    expect(跟进).not.toBe("");
    expect(存了).toEqual(["图片.png"]);
  });
});

describe("3 / 4 回执话", () => {
  const 跑 = async (rawContent: string, 接: 飞书接口, 识: string | null, 额外: Record<string, unknown> = {}) => {
    const 发们: string[] = [];
    const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `r${++seq}`, senderExternalId: 号我, rawContent, status: "pending" } });
    await 处理入站消息(行.id, { 接口: 接, 识图: async () => 识, 回执发: async (_o: string, m: { 正文: string }) => void 发们.push(m.正文), ...额外 } as never);
    return 发们;
  };
  it("4 有原件没读出文字：只说去飞书消息页挑，不叫人复制文字重发", async () => {
    const 发 = await 跑(事件("image", { image_key: "k1" }), { 取消息: async () => [], 取资源: async () => PNG }, null, { 卡: { 暂存根: 根 } });
    expect(发.at(-1)).toBe("没读出文字，原件已留下，请到「飞书消息」页挑客户写入。");
  });
  it("4 没取下来：说请再发一次，不说图里没认出文字", async () => {
    const 发 = await 跑(事件("image", { image_key: "k1" }), { 取消息: async () => [], 取资源: async () => null }, null, { 卡: { 暂存根: 根 } });
    expect(发.join("")).toContain("没取下来，请再发一次");
    expect(发.join("")).not.toContain("没认出文字");
  });
  it("4 文件没取下来：说请再发一次，不说类型不支持", async () => {
    const 发 = await 跑(事件("file", { file_key: "f1", file_name: "方案.pdf" }), { 取消息: async () => [], 取资源: async () => null }, null, { 卡: { 暂存根: 根 } });
    expect(发.join("")).toContain("没取下来，请再发一次");
    expect(发.join("")).not.toContain("不支持");
  });
  it("3 发卡失败且附件没挂上：文字回执说清几个没挂", async () => {
    const c = await prisma.customer.create({ data: { name: "示例乙科技公司", phone: "", salesOwnerId: 我id } });
    const 卡 = { id: "c1", kind: "add_followup", customerId: c.id, customerName: "x", type: "WECHAT", title: "", content: "AI 要点：聊了报价", occurredAt: "", reason: "r" } as unknown as Proposal;
    const 发 = await 跑(事件("image", { image_key: "k1" }), { 取消息: async () => [], 取资源: async () => PNG }, "示例乙科技公司报价", {
      出卡: async () => ({ 卡们: [卡] }),
      写卡: async (_u: unknown, x: Proposal): Promise<ApplyResult> => ({ ok: true, message: "已记", 撤销: { kind: "add_followup", customerId: c.id, id: (await prisma.followUp.create({ data: { customerId: (x as { customerId: string }).customerId, ownerId: 我id, type: "OTHER", title: "微信", content: "x" } })).id } }),
      卡: { 暂存根: 根, 发卡: async () => { throw new Error("发不出"); }, 挂依赖: async () => ({ 认权: async () => null, 已有: async () => 0, 存: async () => { throw new Error("盘满"); } }) },
    });
    expect(发.at(-1)).toContain("1 个附件没有挂上");
  });
});

describe("6 同一入站挂附件占位", () => {
  it("连点同时挂两次，同一附件只存一份", async () => {
    暂存附件们("inbound12345", [{ 类: "图片", 名: "现场.png", 字节: PNG }], 根);
    let n = 0;
    const 依赖: 挂依赖 = { 认权: async () => null, 已有: async () => 0, 存: async () => { n++; await new Promise((r) => setTimeout(r, 5)); return { id: `a${n}` }; } };
    const [甲, 乙] = await Promise.all([挂附件们("fu1", [0], "inbound12345", 依赖, 根), 挂附件们("fu1", [0], "inbound12345", 依赖, 根)]);
    expect(n).toBe(1);
    expect(甲.存了[0].附件id).toBe(乙.存了[0].附件id);
  });
});
