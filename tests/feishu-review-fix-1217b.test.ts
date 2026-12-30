/**
 * T-0521 审后修：抢到锁后重核（交错）。固定注入时钟，数据编造。
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => 开关.get("feishu-inbound") === true }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({}) }));

import { 处理卡片回调, type 回调依赖 } from "@/packs/feishu/lib/feishu-card-action";
import { 存态, 读卡片态, 初始态 } from "@/packs/feishu/lib/feishu-card-flow";
import type { Proposal } from "@/lib/agent/proposals";

afterAll(() => prisma.$disconnect());
const T0 = 1_800_000_000_000;
const 号我 = "ou_me";
let 我 = "";
let seq = 0;
const 写过: Proposal[] = [];
const 依赖 = (): 回调依赖 => ({
  现在: () => T0,
  更新卡: async () => {},
  写卡: async (_u, c) => { 写过.push(c); return { ok: true as const, message: "已记", 撤销: { kind: "add_followup" as const, customerId: (c as { customerId: string }).customerId, id: "fu" } }; },
});
const 点 = (消息号: string, act: string, i: number, v: number | null) => ({
  header: { event_id: `ev${++seq}`, event_type: "card.action.trigger" },
  event: { operator: { open_id: 号我 }, action: { value: { act, i, ...(v !== null ? { v } : {}) }, form_value: {}, tag: "button" }, context: { open_message_id: 消息号 } },
});
const 提案 = (): Proposal => ({ id: "c1", kind: "add_followup", customerId: "", customerName: "x", type: "WECHAT", title: "", content: "要点", occurredAt: "", reason: "r" }) as unknown as Proposal;
const 建客户 = (name: string) => prisma.customer.create({ data: { name, phone: "", salesOwnerId: 我 } });

async function 选人行(候选: string[], 选版?: number) {
  const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `e${++seq}`, senderExternalId: 号我, rawContent: "{}", status: "draft", draftJson: JSON.stringify({ 文: "原文", 卡: 提案(), 候选, 原因: "挑一位" }) } });
  await 存态(行.id, { ...初始态({ 模式: "选人", 客户名: "", 要点: "x", 附: [], 待办卡: [] }), 消息号: `om_${行.id}`, ...(选版 !== undefined ? { 选版 } : {}) });
  return 行;
}
/** 在抢锁那次读库之前，插入一次改动（模拟：认人之后、抢锁之前飞书里回了一句客户名） */
function 抢锁前插入(改: () => Promise<void>) {
  const d = prisma.inboundCommunicationIngest as unknown as { findUnique: (a: unknown) => Promise<unknown> };
  const 原 = d.findUnique.bind(d);
  let 过 = false;
  const spy = vi.spyOn(d, "findUnique").mockImplementation(async (a: unknown) => { if (!过) { 过 = true; await 改(); } return 原(a); });
  return spy;
}

beforeEach(async () => {
  await resetDb();
  开关.clear(); 开关.set("feishu-inbound", true);
  写过.length = 0;
  vi.restoreAllMocks();
  我 = (await prisma.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x", feishuOpenId: 号我 } })).id;
});

describe("抢到锁后重核动作对模式和选版", () => {
  it("认人之后、抢锁之前候选被换（选版变）：旧序号不许写给另一位，放锁、回「这张卡已变动」", async () => {
    const [a, b, z] = [await 建客户("示例甲"), await 建客户("示例乙"), await 建客户("示例丙")];
    const 行 = await 选人行([a.id, b.id], T0 - 1);
    const 消息号 = `om_${行.id}`;
    抢锁前插入(async () => {
      const 草 = JSON.parse((await prisma.inboundCommunicationIngest.findFirstOrThrow({ where: { id: 行.id } })).draftJson!);
      草.候选 = [z.id];
      await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { draftJson: JSON.stringify({ ...草, 卡片态: { ...草.卡片态, 选版: T0 } }) } });
    });
    const r = await 处理卡片回调(点(消息号, "pick", 0, T0 - 1), 依赖());
    await r.后台;
    expect(r.响应.toast.content).toContain("这张卡已变动，请看最新的卡片");
    expect(写过.length).toBe(0);
    const 后 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } });
    expect(后.customerId).toBeNull();
    expect(读卡片态(后.draftJson)?.忙).toBeUndefined();
  });
  it("认人之后、抢锁之前卡已变成写前确认（回了客户名）：旧「选客户」钮不写，锁放掉", async () => {
    const [a, z] = [await 建客户("示例甲"), await 建客户("示例丙")];
    const 行 = await 选人行([a.id, z.id]);
    抢锁前插入(async () => {
      const 草 = JSON.parse((await prisma.inboundCommunicationIngest.findFirstOrThrow({ where: { id: 行.id } })).draftJson!);
      await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { customerId: z.id, draftJson: JSON.stringify({ ...草, 候选: [z.id], 卡片态: { ...草.卡片态, 模式: "写前确认", 客户名: "示例丙" } }) } });
    });
    const r = await 处理卡片回调(点(`om_${行.id}`, "pick", 1, null), 依赖());
    await r.后台;
    expect(r.响应.toast.content).toContain("这张卡已变动");
    expect(写过.length).toBe(0);
    expect(读卡片态((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } })).draftJson)?.忙).toBeUndefined();
  });
  it("旧卡没有选版字段：照旧能点", async () => {
    const a = await 建客户("示例甲");
    const 行 = await 选人行([a.id]);
    const r = await 处理卡片回调(点(`om_${行.id}`, "pick", 0, null), 依赖());
    await r.后台;
    expect(r.响应.toast.content).not.toContain("已变动");
    expect(写过.length + (await prisma.inboundCommunicationIngest.count({ where: { customerId: a.id } }))).toBeGreaterThan(0);
  });
});
