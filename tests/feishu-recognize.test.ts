/**
 * T-0388 认客户五处（飞书入口）：回执说真话、写入前确认落待挑页带候选、多卡只写跟进卡、AI 断线重试 1 次、写入不重试。
 * 模型用注入替身 / mock 的 runAgent，不连网、不连真飞书；客户名全是编造。不读真实今天。
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({
  ...(await 原<object>()),
  飞书入站能力开着: () => true,
  飞书直写开着: () => 开关.get("feishu-inbound") === true,
}));
vi.mock("next/headers", () => ({
  cookies: async () => {
    throw new Error("请求已结束");
  },
}));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({}) }));
vi.mock("@/lib/agent/paste-autofill", async (原) => ({ ...(await 原<object>()), 粘贴直写后续: async () => ({}) }));
const 跑模型 = vi.fn();
vi.mock("@/lib/agent/run", async (原) => ({ ...(await 原<object>()), runAgent: (...a: unknown[]) => 跑模型(...a) }));

import { 处理入站消息, 飞书写前确认键, 读草稿 } from "@/packs/feishu/lib/feishu-direct";
import { 对上几位话 } from "@/packs/feishu/lib/feishu-ask-judge";
import { 清回执记录 } from "@/packs/feishu/lib/feishu-receipt";
import { 回执待挑话, 回执AI没跑完话, 给人看的原因 } from "@/packs/feishu/lib/feishu-receipt-text";
import { 直写功能键 } from "@/lib/agent/direct-write";
import type { Proposal } from "@/lib/agent/proposals";
import type { ApplyResult } from "@/app/(app)/dashboard/apply";

const 跟进卡 = (customerId: string): Proposal => ({ id: "c1", kind: "add_followup", customerId, customerName: "x", type: "WECHAT", title: "", content: "聊了报价", occurredAt: "", reason: "r" }) as unknown as Proposal;
const 待办卡 = (customerId: string): Proposal => ({ id: "p1", kind: "add_plan", customerId, customerName: "x", subject: "回访", plannedAt: "", method: "电话", reason: "r" }) as unknown as Proposal;
const 事件 = (text: string) => JSON.stringify({ event: { message: { message_id: "om_1", message_type: "text", content: JSON.stringify({ text }) } } });
const 号我 = "ou_me";
let 我 = "";
let seq = 0;
const 落 = (text: string) => prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `r${++seq}`, senderExternalId: 号我, rawContent: 事件(text), status: "pending" } });
const 写成功 = (写们: Proposal[]) => async (_我: unknown, c: Proposal): Promise<ApplyResult> => {
  写们.push(c);
  return { ok: true, message: "已记", 撤销: { kind: "add_followup", customerId: (c as { customerId: string }).customerId, id: "fu_1" } };
};
const 建客户 = (name: string) => prisma.customer.create({ data: { name, phone: "", salesOwnerId: 我 } });
const 收发 = () => {
  const 话: string[] = [];
  return { 话, 发: async (_o: string, m: { 正文: string }) => void 话.push(m.正文) };
};
const 等发出 = () => new Promise((r) => setTimeout(r, 0));

beforeEach(async () => {
  跑模型.mockReset();
  清回执记录();
  await resetDb();
  开关.clear();
  开关.set("feishu-inbound", true);
  开关.set(直写功能键, true);
  我 = (await prisma.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x", feishuOpenId: 号我 } })).id;
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe("回执说真话", () => {
  it("认出了客户但规则不让写 → 「认出是「客户」，但没写入：原因」，不再说没能确定是哪位", async () => {
    const c = await 建客户("星河贸易有限公司");
    const 行 = await 落("星河贸易有限公司报价");
    const { 话, 发 } = 收发();
    const r = await 处理入站消息(行.id, { 出卡: async () => ({ 卡们: [跟进卡(c.id)] }), 写卡: async () => ({ ok: false, error: "这条线索还没分配，先分配后才能记沟通" }), 回执发: 发 });
    await 等发出();
    expect(r.结果).toBe("待挑");
    expect(话).toEqual(["认出是「星河贸易有限公司」，但没写入：这条线索还没分配，先分配后才能记沟通"]);
    expect(话[0]).not.toContain(回执待挑话);
    const 后 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } });
    expect(后.status).toBe("draft");
    expect(读草稿(后.draftJson)?.候选).toEqual([c.id]);
  });

  it("原因里带内部词（字段名、报错原文）→ 换成通用说法，不原样发出去", async () => {
    const c = await 建客户("星河贸易有限公司");
    const 行 = await 落("星河贸易有限公司报价");
    const { 话, 发 } = 收发();
    await 处理入站消息(行.id, { 出卡: async () => ({ 卡们: [跟进卡(c.id)] }), 写卡: async () => ({ ok: false, error: "PrismaClientKnownRequestError: followUp_project_id 为空" }), 回执发: 发 });
    await 等发出();
    expect(话[0]).toBe("认出是「星河贸易有限公司」，但没写入：按系统规则这次不能写入");
    expect(给人看的原因("跟进类型「WECHAT」不是合法取值")).toBe("按系统规则这次不能写入");
    expect(给人看的原因("你没有权限")).toBe("你没有权限");
  });

  it("真认不出 → 还是「没能确定是哪位客户」", async () => {
    await 建客户("星河贸易有限公司");
    const 行 = await 落("今天聊了报价和交期");
    const { 话, 发 } = 收发();
    await 处理入站消息(行.id, { 出卡: async () => ({ 卡们: [] }), 回执发: 发 });
    await 等发出();
    expect(话[0]).toBe(回执待挑话);
  });

  it("AI 出错 → 「这次 AI 没跑完，没有写入…」，不说没能确定是哪位客户", async () => {
    const 行 = await 落("星河贸易有限公司报价");
    const { 话, 发 } = 收发();
    await 处理入站消息(行.id, { 出卡: async () => { throw new Error("模型挂了"); }, 回执发: 发 });
    await 等发出();
    expect(话).toEqual([回执AI没跑完话]);
    expect(回执AI没跑完话).toBe("这次 AI 没跑完，没有写入，请到系统里挑客户或稍后重发");
  });
});

describe("写入前确认开着", () => {
  it("落待挑页：候选 = 认出的这一位、原因「已认出客户，等你确认」，不写，回执说认出了谁", async () => {
    const c = await 建客户("星河贸易有限公司");
    开关.set(飞书写前确认键, true);
    const 行 = await 落("星河贸易有限公司报价");
    const 写们: Proposal[] = [];
    const { 话, 发 } = 收发();
    const r = await 处理入站消息(行.id, { 出卡: async () => ({ 卡们: [跟进卡(c.id)] }), 写卡: 写成功(写们), 回执发: 发 });
    await 等发出();
    expect(r.结果).toBe("待挑");
    expect(写们).toEqual([]);
    const 后 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } });
    expect(后.status).toBe("draft");
    expect(后.followUpId).toBeNull();
    expect(读草稿(后.draftJson)).toMatchObject({ 候选: [c.id], 原因: "已认出客户，等你确认", 卡: { kind: "add_followup" } });
    expect(话).toHaveLength(1);
    expect(话[0]).toContain("认出是「星河贸易有限公司」");
    expect(话[0]).toContain("没有直接写入");
  });

  it("开着时多候选仍是多候选（候选不会被缩成一位）", async () => {
    const a = await 建客户("同名公司");
    const b = await 建客户("同名公司");
    开关.set(飞书写前确认键, true);
    const 行 = await 落("同名公司报价");
    await 处理入站消息(行.id, { 出卡: async () => ({ 卡们: [跟进卡(a.id)] }), 写卡: 写成功([]), 回执发: async () => {} });
    const 草 = 读草稿((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } })).draftJson);
    expect([...(草?.候选 ?? [])].sort()).toEqual([a.id, b.id].sort());
  });
});

describe("多卡", () => {
  it("跟进卡 + 同一位客户的待办卡 → 写跟进卡，待办卡不写，回执说清另有 1 张待办没写", async () => {
    const c = await 建客户("星河贸易有限公司");
    const 行 = await 落("星河贸易有限公司报价");
    const 写们: Proposal[] = [];
    const { 话, 发 } = 收发();
    const r = await 处理入站消息(行.id, { 出卡: async () => ({ 卡们: [待办卡(c.id), 跟进卡(c.id)] }), 写卡: 写成功(写们), 回执发: 发 });
    await 等发出();
    expect(r.结果).toBe("已写入");
    expect(写们.map((x) => x.kind)).toEqual(["add_followup"]);
    expect(话[0]).toContain("已记到「星河贸易有限公司」");
    expect(话[0]).toContain("另有 1 张待办卡没有自动写入");
  });

  it("待办卡指向别的客户 → 不写", async () => {
    const c = await 建客户("星河贸易有限公司");
    const d = await 建客户("另一家公司");
    const 行 = await 落("星河贸易有限公司报价");
    const 写们: Proposal[] = [];
    const 回执发 = vi.fn(async () => {});
    const r = await 处理入站消息(行.id, { 出卡: async () => ({ 卡们: [跟进卡(c.id), 待办卡(d.id)] }), 写卡: 写成功(写们), 回执发 });
    expect(r.结果).toBe("跳过"); // T-1394：一条说到两位客户不记、请分开发
    expect((回执发.mock.calls[0] as unknown[])?.[1]).toMatchObject({ 正文: 对上几位话(["另一家公司", "星河贸易有限公司"]) });
    expect(写们).toEqual([]);
  });
});

describe("AI 断线重试（只在出卡这一步）", () => {
  const 网络错 = () => new Error("连不上 AI 服务，检查一下网络再试");
  it("第一次断线、第二次成功 → 出卡跑 2 次，照常写入一次", async () => {
    const c = await 建客户("星河贸易有限公司");
    跑模型.mockRejectedValueOnce(网络错()).mockResolvedValueOnce({ proposals: [跟进卡(c.id)] });
    const 行 = await 落("星河贸易有限公司报价");
    const 写们: Proposal[] = [];
    const r = await 处理入站消息(行.id, { 写卡: 写成功(写们), 回执发: async () => {} });
    expect(r.结果).toBe("已写入");
    expect(跑模型).toHaveBeenCalledTimes(2);
    expect(写们).toHaveLength(1);
  });

  it("两次都断线 → 只跑 2 次，不写，回执说 AI 没跑完", async () => {
    跑模型.mockRejectedValue(网络错());
    const 行 = await 落("星河贸易有限公司报价");
    const 写们: Proposal[] = [];
    const { 话, 发 } = 收发();
    await 处理入站消息(行.id, { 写卡: 写成功(写们), 回执发: 发 });
    await 等发出();
    expect(跑模型).toHaveBeenCalledTimes(2);
    expect(写们).toEqual([]);
    expect(话).toEqual([回执AI没跑完话]);
  });

  it("业务错误不重试", async () => {
    跑模型.mockRejectedValue(new Error("AI 回答被长度限制截断（模型 x）"));
    const 行 = await 落("星河贸易有限公司报价");
    await 处理入站消息(行.id, { 写卡: 写成功([]), 回执发: async () => {} });
    expect(跑模型).toHaveBeenCalledTimes(1);
  });

  it("写入步骤绝不重试：写卡抛网络类错误也只调 1 次", async () => {
    const c = await 建客户("星河贸易有限公司");
    跑模型.mockResolvedValue({ proposals: [跟进卡(c.id)] });
    const 行 = await 落("星河贸易有限公司报价");
    const 写 = vi.fn(async () => {
      throw networkErr();
    });
    function networkErr() {
      return Object.assign(new Error("fetch failed"), { code: "ECONNRESET" });
    }
    await 处理入站消息(行.id, { 写卡: 写, 回执发: async () => {} });
    expect(写).toHaveBeenCalledTimes(1);
    expect(跑模型).toHaveBeenCalledTimes(1);
  });
});
