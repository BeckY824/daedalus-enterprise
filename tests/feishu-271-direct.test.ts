/** 271-2/3：真实直写时模型失败也存「总结」（待确认列表能再总结）；草稿原文上限 20 万字，尾部不被截掉。固定输入、模型替身 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import type { SessionUser } from "@/lib/auth";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 
  新功能开着: (k: string) => 开关.get(k) === true,
}));
vi.mock("@/lib/capability-store", async (原) => ({
  ...(await 原<object>()),
  读能力开关: (k: string) => 开关.get(k),
}));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({
  ...(await 原<object>()),
  飞书入站能力开着: () => true,
  飞书直写开着: () => 开关.get("feishu-inbound") === true,
}));
const 请求态 = { 有请求: false };
vi.mock("next/headers", () => ({
  cookies: async () => {
    if (!请求态.有请求) throw new Error("请求已结束");
    return { get: () => undefined };
  },
}));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({}) }));
const 后续 = vi.fn(async (_u: unknown, _i: unknown): Promise<{ 话?: string }> => ({}));
vi.mock("@/lib/agent/paste-autofill", async (原) => ({
  ...(await 原<object>()),
  粘贴直写后续: (u: unknown, i: unknown) => 后续(u, i),
}));

import { 处理入站消息 } from "@/packs/feishu/lib/feishu-direct";
import { 待确认列表 } from "@/packs/feishu/lib/feishu-inbox";
import { 再总结一次 } from "@/packs/feishu/lib/feishu-resummary";
import { 直写功能键 } from "@/lib/agent/direct-write";
import type { Proposal } from "@/lib/agent/proposals";
import type { ApplyResult } from "@/app/(app)/dashboard/apply";

let 我 = "";
let seq = 0;
const 卡 = (customerId: string) => ({ id: "c1", kind: "add_followup", customerId, customerName: "x", type: "WECHAT", title: "", content: "聊了报价", occurredAt: "", reason: "r" }) as unknown as Proposal;
const 落 = (text: string) => prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `e${++seq}`, senderExternalId: "ou_me", rawContent: JSON.stringify({ event: { message: { message_id: `om_${seq}`, message_type: "text", content: JSON.stringify({ text }) } } }), status: "pending" } });
const 写好 = async (_u: unknown, c: Proposal): Promise<ApplyResult> => ({ ok: true, message: "已记", 撤销: { kind: "add_followup", customerId: (c as { customerId: string }).customerId, id: "fu_1" } });

beforeEach(async () => {
  await resetDb();
  开关.clear();
  开关.set("feishu-inbound", true);
  开关.set(直写功能键, true);
  我 = (await prisma.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x", feishuOpenId: "ou_me" } })).id;
});
afterAll(() => prisma.$disconnect());

describe("271-2 直写模型失败 → 能再总结", () => {
  it("真实直写、模型失败：待确认列表这条 能再总结 = true", async () => {
    const c = await prisma.customer.create({ data: { name: "星河贸易有限公司", phone: "", salesOwnerId: 我 } });
    const 行 = await 落("星河贸易有限公司的王总说下周定报价");
    const r = await 处理入站消息(行.id, { 出卡: async () => ({ 卡们: [卡(c.id)] }), 写卡: 写好, 总结: { 配了: async () => true, 模型: async () => { throw new Error("boom"); } } });
    expect(r.结果).toBe("已写入");
    const me = { id: 我, name: "becky", email: "me", role: "SALES", title: "", avatar: null } as SessionUser;
    const 列 = await 待确认列表(me);
    expect(列.find((x) => x.id === 行.id)?.能再总结).toBe(true);
  });
});

describe("271-3 草稿原文上限 20 万字", () => {
  it("3 万字末尾带标记：草稿里有尾标记，再总结的提示里也有", async () => {
    const 尾 = "尾标记XYZ";
    const 长 = "星".repeat(30000) + 尾;
    const 行 = await 落(长);
    await 处理入站消息(行.id, { 出卡: async () => ({ 卡们: [] }), 总结: { 配了: async () => true, 模型: async () => { throw new Error("boom"); } } });
    const 后 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } });
    expect(JSON.parse(后.draftJson ?? "{}").文).toContain(尾);
    const 提示们: string[] = [];
    const me = { id: 我, name: "becky", email: "me", role: "SALES", title: "", avatar: null } as SessionUser;
    await 再总结一次(me, 行.id, { 总结: { 配了: async () => true, 模型: async (p: string) => { 提示们.push(p); return { 总结: "谈了什么：报价" }; } } });
    expect(提示们.join("")).toContain(尾);
  });
});
