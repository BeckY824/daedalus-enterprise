/**
 * T-1462 真入口：处理入站消息（系统按昵称定客户）+ 处理卡片回调 / 挑客户写入。数据全是编造的。
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, vi, beforeEach, afterAll, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { zipSync, strToU8 } from "fflate";
import { prisma } from "@/lib/prisma";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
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

import { 等通知推完 } from "@/lib/enterprise/notify";
import { 处理入站消息 } from "@/packs/feishu/lib/feishu-direct";
import { 清回执记录 } from "@/packs/feishu/lib/feishu-receipt";
import { 读卡片态 } from "@/packs/feishu/lib/feishu-card-flow";
import { 处理卡片回调 } from "@/packs/feishu/lib/feishu-card-action";
import { 飞书写前确认键 } from "@/packs/feishu/lib/feishu-direct";
import { 直写功能键 } from "@/lib/agent/direct-write";
import type { 飞书接口 } from "@/packs/feishu/lib/feishu-extract";
import type { Proposal } from "@/lib/agent/proposals";
import type { ApplyResult } from "@/app/(app)/dashboard/apply";

const 根 = fs.mkdtempSync(path.join(os.tmpdir(), "crm-two-"));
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
const 存名们: string[] = [];
const 改们: string[] = [];
const 卡依赖 = (改: { 发卡?: (o: string, 卡: Record<string, unknown>, u: string) => Promise<string> } = {}) => ({
  暂存根: 根,
  发卡: 改.发卡 ?? (async (_o: string, 卡: Record<string, unknown>) => (发们.push(卡), `om_card_${发们.length}`)),
  更新卡: async (...a: unknown[]) => void 改们.push(JSON.stringify(a)),
  挂依赖: async () => ({ 认权: async () => null, 已有: async () => 0, 存: async (x: { name: string }) => (存名们.push(x.name), { id: `att_${x.name}` }) }),
});
const 行of = (id: string) => prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } });

beforeEach(async () => {
  清回执记录();
  await resetDb();
  开关.clear();
  开关.set("feishu-inbound", true);
  开关.set(直写功能键, true);
  发们.length = 0;
  存名们.length = 0;
  fs.rmSync(根, { recursive: true, force: true });
  fs.mkdirSync(根, { recursive: true });
  我 = (await prisma.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x", feishuOpenId: 号我 } })).id;
});
afterEach(() => vi.unstubAllEnvs());

const 话 = "这条里还提到另一位客户，那部分没有记";
const 沟 = (c: { id: string; name: string }, content: string) => ({ id: `f-${c.id}`, kind: "add_followup", customerId: c.id, customerName: c.name, type: "WECHAT", title: "", content, occurredAt: "", reason: "r" }) as unknown as Proposal;
const 办 = (c: { id: string; name: string }, subject: string) => ({ id: `p-${c.id}`, kind: "add_plan", customerId: c.id, customerName: c.name, subject, plannedAt: "", method: "电话", reason: "r" }) as unknown as Proposal;
const 两位 = async () => [await 建客户("编造公司甲"), await 建客户("编造公司乙")] as const;
/** 合并转发的聊天包进来，系统按昵称定了甲 */
async function 进来(甲: { id: string }, 卡们: Proposal[], 写们: Proposal[], 正文 = "编造公司甲报价，另外编造公司乙要样品", 定名 = "编造公司甲") {
  const 行 = await 落();
  const { 话: 回执, 发 } = 收发();
  await 处理入站消息(行.id, { 接口: 接(微包("示例甲", 正文)), 识图: async () => null, 总结: async () => null, 出卡: async () => ({ 卡们 }), 定客户: async () => ({ 种: "唯一" as const, 客户id: 甲.id, 客户名: 定名, 依据: "昵称" as const, 闸料: { 命中名: [], 我方昵称们: [] } }), 写卡: 写成功(写们), 回执发: 发, 卡: 卡依赖() } as never);
  await 等发出();
  return { 行, 回执: 回执.join("\n"), 态: 读卡片态((await 行of(行.id)).draftJson)! };
}
const 内容 = (c: Proposal) => String((c as { content?: string }).content);
const 事 = (cs: Proposal[]) => cs.map((c) => (c as { subject?: string }).subject);
let 事件 = 0;
const 点 = async (消息号: string, act: string, 写们: Proposal[], i?: number, 出卡?: (x: { 文: string }) => Promise<unknown>) => {
  const 版 = 读卡片态((await prisma.inboundCommunicationIngest.findFirstOrThrow({ select: { draftJson: true } })).draftJson)?.选版;
  const r = await 处理卡片回调(
    { header: { event_id: `ev${++事件}`, event_type: "card.action.trigger" }, event: { operator: { open_id: 号我 }, action: { value: { act, ...(i !== undefined ? { i } : {}), ...(act === "pick" && 版 !== undefined ? { v: 版 } : {}) }, form_value: {}, tag: "button" }, context: { open_message_id: 消息号 } } },
    { ...卡依赖(), 写卡: 写成功(写们), ...(出卡 ? { 出卡 } : {}) } as never,
  );
  await r.后台;
  await 等通知推完();
};
/** 「不是这位」之后点挑人单里的某一位（系统定客户时候选只有甲，这里补上几位） */
async function 换到(r: Awaited<ReturnType<typeof 进来>>, 候选: string[], i: number, 写们: Proposal[], 出卡?: (x: { 文: string }) => Promise<unknown>) {
  const 草 = JSON.parse((await 行of(r.行.id)).draftJson!) as Record<string, unknown>;
  await prisma.inboundCommunicationIngest.update({ where: { id: r.行.id }, data: { draftJson: JSON.stringify({ ...草, 候选 }) } });
  await 点(r.态.消息号!, "notthis", 写们);
  await 点(r.态.消息号!, "pick", 写们, i, 出卡);
}

describe("系统定了客户，归位之前先分", () => {
  it("直接写入：另一位的沟通和待办不进选定这位，回执说明", async () => {
    const [甲, 乙] = await 两位();
    const 写们: Proposal[] = [];
    const r = await 进来(甲, [沟(甲, "甲谈报价"), 沟(乙, "乙要样品"), 办(甲, "回甲报价"), 办(乙, "给乙寄样")], 写们);
    expect(写们).toHaveLength(1);
    expect(内容(写们[0])).toBe("甲谈报价");
    expect(事(r.态.待办卡)).toEqual(["回甲报价"]);
    expect(r.态.另一位).toBe(true);
    expect(r.回执 + JSON.stringify(发们)).toContain(话);
  });
  it("甲只有待办：正文写那条待办的事，不写乙的话", async () => {
    const [甲, 乙] = await 两位();
    const 写们: Proposal[] = [];
    await 进来(甲, [沟(乙, "乙要样品"), 办(甲, "回甲报价")], 写们);
    expect(写们.map(内容)).toEqual(["聊到：回甲报价（原内容里提到两位客户，这位的部分没整理出来，请补写）"]);
  });
  it("甲换乙（不是这位 → 点选乙）：乙的沟通和待办都在，甲名下不留", async () => {
    开关.set(飞书写前确认键, true);
    const [甲, 乙] = await 两位();
    const 写们: Proposal[] = [];
    const r = await 进来(甲, [沟(甲, "甲谈报价"), 沟(乙, "乙要样品"), 办(甲, "回甲报价"), 办(乙, "给乙寄样")], 写们);
    const 草 = JSON.parse((await 行of(r.行.id)).draftJson!) as Record<string, unknown>;
    await prisma.inboundCommunicationIngest.update({ where: { id: r.行.id }, data: { draftJson: JSON.stringify({ ...草, 候选: [甲.id, 乙.id] }) } });
    await 点(r.态.消息号!, "notthis", 写们);
    expect(写们).toHaveLength(0);
    await 点(r.态.消息号!, "pick", 写们, 0);
    expect(写们.map(内容)).toEqual(["乙要样品"]);
    expect((写们[0] as { customerId?: string }).customerId).toBe(乙.id);
    const 态 = 读卡片态((await 行of(r.行.id)).draftJson)!;
    expect(事(态.待办卡)).toEqual(["给乙寄样"]);
  });
  it("选了乙、乙有两个项目：先停下来选项目，卡上只列乙的待办", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1"); // 判项目只在企业版生效
    await prisma.entMember.create({ data: { userId: 我, bizRole: "sales" } });
    忘掉企业版范围();
    开关.set(飞书写前确认键, true);
    const [甲, 乙] = await 两位();
    for (const name of ["编造项目一", "编造项目二"]) await prisma.project.create({ data: { name, customerId: 乙.id, ownerId: 我, creatorId: 我, phase: "商机", node: "方案报价" } });
    const 写们: Proposal[] = [];
    const r = await 进来(甲, [沟(甲, "甲谈报价"), 沟(乙, "乙要样品"), 办(甲, "回甲报价"), 办(乙, "给乙寄样")], 写们);
    await 换到(r, [甲.id, 乙.id], 0, 写们);
    expect(写们).toHaveLength(0);
    const 态 = 读卡片态((await 行of(r.行.id)).draftJson)!;
    expect(态.模式).toBe("写前确认");
    expect(态.项目?.种).toBe("多个");
    expect(事(态.待办卡)).toEqual(["给乙寄样"]);
  });
});

describe("换成两位都不是的丙", () => {
  it("各张沟通合回去、待办都在", async () => {
    开关.set(飞书写前确认键, true);
    const [甲, 乙] = await 两位();
    const 丙 = await 建客户("编造公司丙");
    const 写们: Proposal[] = [];
    const r = await 进来(甲, [沟(甲, "甲谈报价"), 沟(乙, "乙要样品"), 办(甲, "回甲报价"), 办(乙, "给乙寄样")], 写们);
    await 换到(r, [甲.id, 乙.id, 丙.id], 1, 写们); // 「不是这位」后单里没有甲
    expect(写们.map(内容)).toEqual(["甲谈报价\n乙要样品"]);
    expect((写们[0] as { customerId?: string }).customerId).toBe(丙.id);
    expect(事(读卡片态((await 行of(r.行.id)).draftJson)!.待办卡)).toEqual(["回甲报价", "给乙寄样"]);
  });
});

describe("补拟待办只拿选定那位那张", () => {
  const 正文 = "编造公司甲报价，另外编造公司乙要样品，下周三再约";
  async function 走(乙话: string) {
    开关.set(飞书写前确认键, true);
    const [甲, 乙] = await 两位();
    const 写们: Proposal[] = [];
    const 给模型: string[] = [];
    const r = await 进来(甲, [沟(甲, "甲谈报价"), 沟(乙, 乙话)], 写们, 正文);
    // 聊天包里的日期是编造的旧日子，认不出「约了」：直接在卡片态上记上
    const 底 = JSON.parse((await 行of(r.行.id)).draftJson!) as { 卡片态: object };
    await prisma.inboundCommunicationIngest.update({ where: { id: r.行.id }, data: { draftJson: JSON.stringify({ ...底, 卡片态: { ...底.卡片态, 约了: true } }) } });
    await 换到(r, [甲.id, 乙.id], 0, 写们, async (x) => (给模型.push(x.文), { 卡们: [] }));
    return 给模型;
  }
  it("只给乙的内容，不给整段原文", async () => {
    const 给模型 = await 走("乙要样品，下周三寄");
    expect(给模型).toHaveLength(1);
    expect(给模型[0]).toContain("乙要样品");
    expect(给模型[0]).not.toContain("甲");
  });
  it("乙那张没有内容：不调模型", async () => {
    expect(await 走("")).toEqual([]);
  });
});

describe("微信聊天包说两位客户，系统没定客户", () => {
  it("挑乙：只记乙的沟通和待办", async () => {
    const [甲, 乙] = await 两位();
    const 写们: Proposal[] = [];
    const 行 = await 落();
    const { 发 } = 收发();
    const 卡们 = [沟(甲, "甲谈报价"), 沟(乙, "乙要样品"), 办(甲, "回甲报价"), 办(乙, "给乙寄样")];
    await 处理入站消息(行.id, { 接口: 接(微包("路人", "两家的事一起说")), 识图: async () => null, 总结: async () => ({ 总结: "甲谈报价，乙要样品" }), 出卡: async () => ({ 卡们 }), 卡: 卡依赖(), 回执发: 发 } as never);
    await 等发出();
    const 态 = 读卡片态((await 行of(行.id)).draftJson)!;
    const 草 = JSON.parse((await 行of(行.id)).draftJson!) as Record<string, unknown>;
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { draftJson: JSON.stringify({ ...草, 候选: [甲.id, 乙.id] }) } });
    await 点(态.消息号!, "pick", 写们, 1);
    expect(写们.map(内容)).toEqual(["乙要样品"]);
    expect(事(读卡片态((await 行of(行.id)).draftJson)!.待办卡)).toEqual(["给乙寄样"]);
  });
});

describe("回客户名挑人", () => {
  async function 出选人卡(甲: { id: string }, 乙: { id: string }) {
    开关.set(飞书写前确认键, true);
    const 行 = await 落();
    const 卡们 = [沟(甲 as never, "甲谈报价"), 沟(乙 as never, "乙要样品"), 办(甲 as never, "回甲报价"), 办(乙 as never, "给乙寄样")];
    await 处理入站消息(行.id, { 接口: 接(微包("路人", "两家的事一起说")), 识图: async () => null, 总结: async () => ({ 总结: "甲谈报价，乙要样品" }), 出卡: async () => ({ 卡们 }), 卡: 卡依赖(), 回执发: 收发().发 } as never);
    await 等发出();
    return 行;
  }
  const 回名 = async (名: string) => {
    const 行 = await 落(JSON.stringify({ event: { message: { message_id: `om_t${seq}`, message_type: "text", chat_type: "p2p", content: JSON.stringify({ text: 名 }) } } }));
    await 处理入站消息(行.id, { 卡: 卡依赖(), 回执发: 收发().发, 出卡: async () => ({ 卡们: [] }) } as never);
    await 等发出();
  };
  const 态of = async (id: string) => 读卡片态((await 行of(id)).draftJson)!;
  it("确认卡只列这位的待办和要点、有说明；换丙后都在、说明消失", async () => {
    const [甲, 乙] = await 两位();
    await 建客户("编造公司丙");
    const 行 = await 出选人卡(甲, 乙);
    await 回名("编造公司乙");
    let 态 = await 态of(行.id);
    expect(事(态.待办卡)).toEqual(["给乙寄样"]);
    expect(态.要点).toBe("乙要样品");
    expect(态.另一位).toBe(true);
    await 回名("编造公司丙");
    态 = await 态of(行.id);
    expect(态.客户名).toBe("编造公司丙");
    expect(事(态.待办卡)).toEqual(["回甲报价", "给乙寄样"]);
    expect(态.另一位).toBeFalsy();
  });
  it("乙、丙、甲连着换：每次按原卡重分，写入只有甲的", async () => {
    const [甲, 乙] = await 两位();
    await 建客户("编造公司丙");
    const 写们: Proposal[] = [];
    const 行 = await 出选人卡(甲, 乙);
    for (const n of ["编造公司乙", "编造公司丙", "编造公司甲"]) await 回名(n);
    const 态 = await 态of(行.id);
    expect(事(态.待办卡)).toEqual(["回甲报价"]);
    expect(态.要点).toBe("甲谈报价");
    expect(态.另一位).toBe(true);
    await 点(态.消息号!, "write", 写们);
    expect(写们.map(内容)).toEqual(["甲谈报价"]);
    expect((写们[0] as { customerId?: string }).customerId).toBe(甲.id);
  });
});

describe("同一家两份档案（只差公司后缀）：不判成别人", () => {
  const 两份 = async () => [await 建客户("编造公司甲"), await 建客户("编造公司甲有限公司")] as const;
  it("沟通挂在另一份上：原话还在，不说另一位", async () => {
    const [甲, 长] = await 两份();
    const 写们: Proposal[] = [];
    const r = await 进来(甲, [沟(长, "谈了报价和交期"), 办(甲, "回甲报价")], 写们);
    expect(写们.map(内容)).toEqual(["谈了报价和交期"]);
    expect(r.态.另一位).toBeFalsy();
    expect(r.回执 + JSON.stringify(发们)).not.toContain(话);
  });
  it("两份加一位名字完全不同的：同一家两张原话都在，不同的照旧分开", async () => {
    const [甲, 长] = await 两份();
    const 乙 = await 建客户("编造公司乙");
    const 写们: Proposal[] = [];
    const r = await 进来(甲, [沟(甲, "甲谈报价"), 沟(长, "甲谈交期"), 沟(乙, "乙要样品")], 写们);
    expect(写们.map(内容)).toEqual(["甲谈报价\n甲谈交期"]);
    expect(r.态.另一位).toBe(true);
  });
});

describe("写入之后", () => {
  /** 真写一条沟通，撤回走现有撤销链 */
  const 真写 = async (_我: unknown, c: Proposal): Promise<ApplyResult> => {
    const { customerId, content } = c as unknown as { customerId: string; content: string };
    const f = await prisma.followUp.create({ data: { customerId, ownerId: 我, occurredAt: new Date(0), type: "WECHAT", title: "记", content } });
    return { ok: true, message: "已记", 撤销: { kind: "add_followup", customerId, id: f.id } };
  };
  async function 写给乙(存们: string[]) {
    开关.set(飞书写前确认键, true);
    const [甲, 乙] = await 两位();
    const 旧 = await Promise.all([甲, 乙].map((c) => prisma.followUp.create({ data: { customerId: c.id, ownerId: 我, occurredAt: new Date(0), type: "WECHAT", title: "记", content: "以前记的" } })));
    const 依赖 = { ...卡依赖(), 写卡: 真写, 挂依赖: async () => ({ 认权: async () => null, 已有: async () => 0, 存: async (x: { followUpId: string; name: string }) => (存们.push(x.followUpId), { id: `att_${存们.length}` }) }) };
    const 行 = await 落();
    const 卡们 = [沟(甲, "甲谈报价"), 沟(乙, "乙要样品")];
    await 处理入站消息(行.id, { 接口: 接(微包("路人", "两家的事一起说")), 识图: async () => null, 总结: async () => null, 出卡: async () => ({ 卡们 }), 卡: 依赖, 回执发: 收发().发 } as never);
    await 等发出();
    const 态 = 读卡片态((await 行of(行.id)).draftJson)!;
    const 草 = JSON.parse((await 行of(行.id)).draftJson!) as Record<string, unknown>;
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { draftJson: JSON.stringify({ ...草, 候选: [甲.id, 乙.id] }) } });
    const 按 = async (act: string, i?: number) => {
      const 版 = 读卡片态((await 行of(行.id)).draftJson)?.选版;
      const r = await 处理卡片回调({ header: { event_id: `ev${++事件}`, event_type: "card.action.trigger" }, event: { operator: { open_id: 号我 }, action: { value: { act, ...(i !== undefined ? { i } : {}), ...(act === "pick" && 版 !== undefined ? { v: 版 } : {}) }, form_value: {}, tag: "button" }, context: { open_message_id: 态.消息号 } } }, 依赖 as never);
      await r.后台;
      await 等通知推完();
    };
    await 按("pick", 1);
    const 新 = await prisma.followUp.findMany({ where: { id: { notIn: 旧.map((f) => f.id) } } });
    return { 行, 乙, 旧, 新, 按 };
  }
  it("原图挂在选定那位的沟通上", async () => {
    const 存们: string[] = [];
    const { 乙, 新 } = await 写给乙(存们);
    expect(新.map((f) => [f.customerId, f.content])).toEqual([[乙.id, "乙要样品"]]);
    expect(存们.length).toBeGreaterThan(0);
    expect(new Set(存们)).toEqual(new Set([新[0].id]));
  });
  it("撤回只撤这一条，提示还在", async () => {
    const { 行, 旧, 新, 按 } = await 写给乙([]);
    await 按("undo");
    const 在 = await prisma.followUp.findMany({ where: { deletedAt: null }, select: { id: true } });
    expect(在.map((f) => f.id).sort()).toEqual(旧.map((f) => f.id).sort());
    expect(新).toHaveLength(1);
    expect(读卡片态((await 行of(行.id)).draftJson)!.另一位).toBe(true);
  });
});

describe("名字一长一短的两家是两位客户（审查四种场面）", () => {
  async function 出卡面(卡们: Proposal[], 回: string) {
    开关.set(飞书写前确认键, true);
    const 行 = await 落();
    await 处理入站消息(行.id, { 接口: 接(微包("路人", "两家的事一起说")), 识图: async () => null, 总结: async () => null, 出卡: async () => ({ 卡们 }), 卡: 卡依赖(), 回执发: 收发().发 } as never);
    await 等发出();
    await 回话(回);
    return { 行, 态: 读卡片态((await 行of(行.id)).draftJson)! };
  }
  async function 回话(名: string) {
    const 行 = await 落(JSON.stringify({ event: { message: { message_id: `om_t${seq}`, message_type: "text", chat_type: "p2p", content: JSON.stringify({ text: 名 }) } } }));
    await 处理入站消息(行.id, { 卡: 卡依赖(), 回执发: 收发().发, 出卡: async () => ({ 卡们: [] }) } as never);
    await 等发出();
    await 等通知推完();
  }
  const 四张 = (甲: { id: string; name: string }, 乙: { id: string; name: string }) => [沟(甲, "甲谈报价"), 沟(乙, "乙要样品"), 办(甲, "回甲报价"), 办(乙, "给乙寄样")];
  const 计划们 = (写们: Proposal[]) => (写们 as unknown as { kind: string; customerId: string; subject: string }[]).filter((c) => c.kind === "add_plan").map((c) => [c.customerId, c.subject]);
  const 卡字 = () => JSON.stringify(发们) + 改们.join("");
  beforeEach(() => void (改们.length = 0));

  for (const [场, 短名, 长名] of [["a 括号带地名", "编造贸易", "编造贸易（某市）"], ["c 两个字的简称", "编造", "编造公司乙"]] as const) {
    it(`${场}：回短名`, async () => {
      const 甲 = await 建客户(短名);
      const 乙 = await 建客户(长名);
      const { 态 } = await 出卡面(四张(甲, 乙), 短名);
      expect(事(态.待办卡)).toEqual(["回甲报价"]);
      expect(态.要点).toBe("甲谈报价");
      expect(卡字()).toContain(话);
      const 写们: Proposal[] = [];
      await 点(态.消息号!, "write", 写们);
      expect(写们.map(内容)).toEqual(["甲谈报价"]);
      await 点(态.消息号!, "todo", 写们);
      expect(计划们(写们)).toEqual([[甲.id, "回甲报价"]]);
    });
  }

  it("b 系统定了短名、直接写入", async () => {
    const 甲 = await 建客户("编造公司甲");
    const 乙 = await 建客户("编造公司甲（某市）");
    const 写们: Proposal[] = [];
    const r = await 进来(甲, 四张(甲, 乙), 写们);
    expect(写们.map(内容)).toEqual(["甲谈报价"]);
    expect(r.回执 + 卡字()).toContain(话);
    expect(r.态.另一位).toBe(true);
    await 点(r.态.消息号!, "todo", 写们);
    expect(计划们(写们)).toEqual([[甲.id, "回甲报价"]]);
  });

  it("d 短名排在最前：两两比较，回乙只留乙的", async () => {
    const 短 = await 建客户("编造公司");
    const [甲, 乙] = await 两位();
    const { 态 } = await 出卡面([沟(短, "总的聊一下"), ...四张(甲, 乙)], "编造公司乙");
    expect(事(态.待办卡)).toEqual(["给乙寄样"]);
    expect(态.要点).toBe("乙要样品");
    expect(卡字()).toContain(话);
    const 写们: Proposal[] = [];
    await 点(态.消息号!, "write", 写们);
    expect(写们.map(内容)).toEqual(["乙要样品"]);
    await 点(态.消息号!, "todo", 写们);
    expect(计划们(写们)).toEqual([[乙.id, "给乙寄样"]]);
  });

  it("同一家两份档案各一张沟通、直接写入：两张都记上", async () => {
    const 甲 = await 建客户("编造公司甲");
    const 长 = await 建客户("编造公司甲 股份有限公司");
    const 写们: Proposal[] = [];
    const r = await 进来(甲, [沟(甲, "甲谈报价"), 沟(长, "甲谈交期")], 写们);
    expect(写们.map(内容)).toEqual(["甲谈报价\n甲谈交期"]);
    expect(r.态.另一位).toBeFalsy();
    expect(r.回执 + 卡字()).not.toContain(话);
  });

  it("换到两位都不是的丙：卡上要点和写进去的正文对得上", async () => {
    const [甲, 乙] = await 两位();
    await 建客户("编造公司丙");
    const { 行 } = await 出卡面(四张(甲, 乙), "编造公司乙");
    await 回话("编造公司丙");
    const 态 = 读卡片态((await 行of(行.id)).draftJson)!;
    expect(事(态.待办卡)).toEqual(["回甲报价", "给乙寄样"]);
    expect(态.要点).toBe("甲谈报价\n乙要样品");
    const 写们: Proposal[] = [];
    await 点(态.消息号!, "write", 写们);
    expect(内容(写们[0])).toContain("两家的事一起说");
  });
});

describe("T-1537 原文还提到别的客户：整段原文不挂到选定那位名下", () => {
  const 原文句 = "原文还提到别的客户，没有挂到这条沟通上，可在飞书聊天里看你发的原消息";
  const 两沟 = (甲: { id: string; name: string }, 乙: { id: string; name: string }) => [沟(甲, "甲谈报价"), 沟(乙, "乙要样品")];
  /** 单发一个不是聊天记录的 txt：原件留着、走选人卡 */
  async function 进txt(卡们: Proposal[]) {
    const 行 = await 落(JSON.stringify({ event: { message: { message_id: "om_txt", message_type: "file", content: JSON.stringify({ file_key: "k", file_name: "拜访.txt" }) } } }));
    await 处理入站消息(行.id, { 接口: 接(strToU8("编造公司甲报价，另外编造公司乙要样品")), 识图: async () => null, 总结: async () => null, 出卡: async () => ({ 卡们 }), 回执发: 收发().发, 卡: 卡依赖() } as never);
    await 等发出();
    return { 行, 回执: "", 态: 读卡片态((await 行of(行.id)).draftJson)! };
  }

  it("聊天包提到甲乙、记到甲：不挂聊天原文，别的附件照挂，卡上说明", async () => {
    const [甲, 乙] = await 两位();
    const r = await 进来(甲, 两沟(甲, 乙), []);
    expect(存名们).toEqual(["a.png"]);
    expect(JSON.stringify(发们)).toContain(原文句);
    expect(r.态.原文已存).toBeUndefined();
  });
  it("聊天包提到甲乙、按昵称定的是丙：原文同样不挂，卡上说明", async () => {
    const [甲, 乙] = await 两位();
    const 丙 = await 建客户("编造公司丙");
    const 写们: Proposal[] = [];
    const r = await 进来(丙, 两沟(甲, 乙), 写们, undefined, "编造公司丙");
    expect(写们.length).toBeGreaterThan(0);
    expect(存名们).toEqual(["a.png"]);
    expect(JSON.stringify(发们)).toContain(原文句);
    expect(r.态.原文已存).toBeUndefined();
  });
  it("只提到甲：和原来一样挂聊天原文，没有那句", async () => {
    const [甲] = await 两位();
    await 进来(甲, [沟(甲, "甲谈报价")], [], "编造公司甲报价");
    expect(存名们).toEqual(["a.png", "聊天原文.txt"]);
    expect(JSON.stringify(发们)).not.toContain(原文句);
  });
  it.each([["甲", 0], ["乙", 1]])("上传 txt 提到甲乙、点选%s：txt 和聊天原文都不挂，只记自己的事", async (_名, i) => {
    const [甲, 乙] = await 两位();
    const r = await 进txt(两沟(甲, 乙));
    const 草 = JSON.parse((await 行of(r.行.id)).draftJson!) as Record<string, unknown>;
    await prisma.inboundCommunicationIngest.update({ where: { id: r.行.id }, data: { draftJson: JSON.stringify({ ...草, 候选: [甲.id, 乙.id] }) } });
    const 写们: Proposal[] = [];
    await 点(r.态.消息号!, "pick", 写们, i);
    expect(写们.map(内容)).toEqual([i === 0 ? "甲谈报价" : "乙要样品"]);
    expect(存名们).toEqual([]);
    expect(改们.join("")).toContain(原文句);
  });
  it("上传 txt 只提到甲：txt 和聊天原文照挂", async () => {
    const [甲] = await 两位();
    const r = await 进txt([沟(甲, "甲谈报价")]);
    await 点(r.态.消息号!, "pick", [], 0);
    expect(存名们).toEqual(["拜访.txt", "聊天原文.txt"]);
  });
  it("不挂原文也照样收尾：按入站行里的原文补记首次有效", async () => {
    const [甲, 乙] = await 两位();
    const { 挂附件并转已写入 } = await import("@/packs/feishu/lib/feishu-card-flow");
    const f = await prisma.followUp.create({ data: { customerId: 甲.id, ownerId: 我, occurredAt: new Date(0), type: "WECHAT", title: "记", content: "好" } });
    const 行 = await 落();
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { followUpId: f.id, draftJson: JSON.stringify({ 文: "编造公司甲想要下周看报价和交期，另外编造公司乙要两份样品先试用", 总结: "好", 分客: 两沟(甲, 乙) }) } });
    const 态 = await 挂附件并转已写入(行.id, { id: 我, name: "becky" } as never, { 模式: "写前确认", 客户名: 甲.name, 要点: "好", 文字条数: 1, 附: [], 勾: [], 条: null, 图字: [], 待办卡: [], 没存: [] } as never, f.id, null, 卡依赖() as never);
    expect(态.原文未挂).toBe(true);
    expect(存名们).toEqual([]);
    expect(await prisma.entFollowUpFirstValid.count({ where: { followUpId: f.id } })).toBe(1);
  });
});
