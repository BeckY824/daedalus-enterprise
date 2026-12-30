/**
 * T-0814：画像项原话对不上没自动填时，那一句要在首页落印和飞书「已写入」卡上看得到，并能点去项目填。
 * 造数照 tests/feishu-card-flow.test.ts；全部编造，不连网。
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, vi, beforeEach, afterAll, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { zipSync, strToU8 } from "fflate";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => 开关.get("feishu-inbound") === true }));
vi.mock("next/headers", () => ({ cookies: async () => { throw new Error("请求已结束"); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({}) }));
vi.mock("@/lib/agent/paste-autofill", async (原) => ({ ...(await 原<object>()), 粘贴直写后续: async () => 后.值 }));
const 后 = vi.hoisted(() => ({ 值: {} as Record<string, unknown> }));

import { 落印行们 } from "@/lib/agent/seal-lines";
import { 处理入站消息 } from "@/packs/feishu/lib/feishu-direct";
import { 清回执记录 } from "@/packs/feishu/lib/feishu-receipt";
import { 读卡片态, 画卡 } from "@/packs/feishu/lib/feishu-card-flow";
import { 直写功能键 } from "@/lib/agent/direct-write";
import type { 飞书接口 } from "@/packs/feishu/lib/feishu-extract";
import type { Proposal } from "@/lib/agent/proposals";
import type { ApplyResult } from "@/app/(app)/dashboard/apply";

const 根 = fs.mkdtempSync(path.join(os.tmpdir(), "crm-unfilled-"));
afterAll(async () => {
  fs.rmSync(根, { recursive: true, force: true });
  await prisma.$disconnect();
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 9, 9, 9]);
/** 编造的微信聊天记录包：对方昵称、发送人昵称、一张图、一句含客户名的话 */
const 微包 = (对方: string, 正文: string) =>
  zipSync({
    "聊天记录.txt": strToU8([`·${对方}`, "2000年3月5日 09:05", 正文, "", "·becky", "2000年3月5日 09:06", "[图片] a.png"].join("\n")),
    "res/a.png": PNG,
  });
const 包事件 = JSON.stringify({ event: { message: { message_id: "om_zip", message_type: "file", content: JSON.stringify({ file_key: "k", file_name: "聊天.zip" }) } } });
const 接 = (数据: Uint8Array): 飞书接口 => ({ 取消息: async () => [], 取资源: async () => 数据 });

const 号我 = "ou_me";
let 我 = "";
let seq = 0;
const 落 = (raw = 包事件) => prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `cf${++seq}`, senderExternalId: 号我, rawContent: raw, status: "pending" } });
const 跟进卡 = (customerId: string): Proposal => ({ id: "c1", kind: "add_followup", customerId, customerName: "x", type: "WECHAT", title: "", content: "AI 要点：聊了报价", occurredAt: "", reason: "r" }) as unknown as Proposal;
const 待办卡 = (customerId: string): Proposal => ({ id: "p1", kind: "add_plan", customerId, customerName: "x", subject: "回访", plannedAt: "", method: "电话", reason: "r" }) as unknown as Proposal;
const 建客户 = (name: string) => prisma.customer.create({ data: { name, phone: "", salesOwnerId: 我 } });
const 写成功 = (写们: Proposal[]) => async (_我: unknown, c: Proposal): Promise<ApplyResult> => {
  写们.push(c);
  return { ok: true, message: "已记", 撤销: { kind: "add_followup", customerId: (c as { customerId: string }).customerId, id: "fu_1" } };
};
const 收发 = () => {
  const 话: string[] = [];
  return { 话, 发: async (_o: string, m: { 正文: string }) => void 话.push(m.正文) };
};
const 等发出 = () => new Promise((r) => setTimeout(r, 0));
const 发们: Record<string, unknown>[] = [];
const 卡依赖 = (改: { 发卡?: (o: string, 卡: Record<string, unknown>, u: string) => Promise<string> } = {}) => ({
  暂存根: 根,
  发卡: 改.发卡 ?? (async (_o: string, 卡: Record<string, unknown>) => (发们.push(卡), `om_card_${发们.length}`)),
  更新卡: async () => {},
  挂依赖: async () => ({ 认权: async () => null, 已有: async () => 0, 存: async (x: { name: string }) => ({ id: `att_${x.name}` }) }),
});
const 行of = (id: string) => prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } });

beforeEach(async () => {
  清回执记录();
  await resetDb();
  开关.clear();
  开关.set("feishu-inbound", true);
  开关.set(直写功能键, true);
  发们.length = 0;
  fs.rmSync(根, { recursive: true, force: true });
  fs.mkdirSync(根, { recursive: true });
  我 = (await prisma.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x", feishuOpenId: 号我 } })).id;
});
afterEach(() => vi.unstubAllEnvs());

const 句 = "预算能力、价格感知、决策链路、竞品信息在沟通原话里对不上，没自动填，要填请到项目画像里填";

describe("首页落印", () => {
  it("没填的那一句单独一行，和推进、提示并存", () => {
    const 行 = 落印行们({ 推进: "已推进到方案", 提示: "已保存。内容太短", 没填: { 话: 句 } } as never);
    expect(行.map((x) => x.testid)).toEqual(["prop-done-push", "prop-done-hint", "prop-done-unfilled"]);
    expect(行[2].话).toBe(句);
  });
  it("全对上（没有这一项）不出", () => {
    expect(落印行们({ 推进: "已推进到方案" }).map((x) => x.testid)).toEqual(["prop-done-push"]);
  });
  it("apply 把没填带给卡，卡存进落印并链到那个项目", () => {
    const 读 = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8");
    expect(读("src/app/(app)/dashboard/apply.ts")).toContain("没填: { 话: 后.没填, 项目: 后.项目");
    expect(读("src/components/ProposalCard.tsx")).toContain("没填: r.没填");
    expect(读("src/components/ProposalCard.tsx")).toContain("落印?.没填?.项目");
  });
});

describe("飞书已写入卡", () => {
  const 发一次 = async () => {
    const c = await 建客户("星河贸易有限公司");
    const 行 = await 落();
    const { 发 } = 收发();
    await 处理入站消息(行.id, { 接口: 接(微包("示例甲", "星河贸易有限公司报价")), 识图: async () => null, 出卡: async () => ({ 卡们: [跟进卡(c.id)] }), 定客户: async () => ({ 种: "唯一" as const, 客户id: c.id, 客户名: "x", 依据: "昵称" as const, 闸料: { 命中名: [], 我方昵称们: [] } }), 写卡: 写成功([]), 回执发: 发, 卡: 卡依赖() });
    await 等发出();
    return { 行, 卡: JSON.stringify(发们[0]) };
  };
  it("卡上写出是哪几项，按钮点进那个项目；卡片态里存着（更新卡时不丢）", async () => {
    vi.stubEnv("ENT_PUBLIC_URL", "https://crm.example.test");
    后.值 = { 话: 句, 没填: 句, 项目: "proj_1" };
    const { 行, 卡 } = await 发一次();
    expect(卡).toContain(句);
    expect(卡).toContain("https://crm.example.test/projects/proj_1");
    const 态 = 读卡片态((await 行of(行.id)).draftJson)!;
    expect(JSON.stringify(画卡(态))).toContain(句);
  });
  it("填进去的那几项也写在卡上；没对上的那句不重复出", async () => {
    vi.stubEnv("ENT_PUBLIC_URL", "https://crm.example.test");
    后.值 = { 话: `自动填入项目画像：预算能力（—→预算匹配）；不对的话在操作记录里逐项退回；${句}`, 没填: 句, 项目: "proj_1", 画像项: [{ 名: "预算能力", 新文: "预算匹配" }] };
    const { 行, 卡 } = await 发一次();
    expect(卡).toContain("自动填入项目画像：预算能力（—→预算匹配）；不对的话在操作记录里逐项退回");
    expect(卡.split(句).length).toBe(2);
    expect(JSON.stringify(画卡(读卡片态((await 行of(行.id)).draftJson)!))).toContain("自动填入项目画像：预算能力");
  });
  it("全对上：不出这句、没有去画像的按钮", async () => {
    vi.stubEnv("ENT_PUBLIC_URL", "https://crm.example.test");
    后.值 = { 话: "自动填入项目画像：预算能力（—→预算匹配）", 项目: "proj_1" };
    const { 卡 } = await 发一次();
    expect(卡).not.toContain("对不上");
    expect(卡).not.toContain("去项目画像里填");
  });
});
