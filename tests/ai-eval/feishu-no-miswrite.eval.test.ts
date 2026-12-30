/**
 * AI 评估集 2/3：飞书 5.1「误写 0 条」（T-0087）。
 *
 * 走飞书真入口 packs/feishu/lib/feishu-direct.ts 的「处理入站消息」：落一条飞书入站行，用「依赖」注入固定模型卡（录放，
 * 不调模型、不连网）与一个会真往库里建跟进的「写卡」。全是「应当拒写」的输入（编造的公司 / 联系人 / 号码），
 * 逐条断言：写卡没被调、结果不是「已写入」、跟进 0 条、客户 / 联系人数不增。
 * 断言有效性：同一套路的正样本（唯一客户）会让跟进变 1 条，见末尾「对照」用例。
 * 不读真实今天，不写日历日期。
 */
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import { prisma, defaultClient } from "@/lib/prisma";
import { resetDb } from "../reset";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async () => {
  const 真 = await vi.importActual<typeof import("@/lib/capability")>("@/lib/capability");
  return { ...真, 新功能开着: (k: string) => 开关.get(k) === true };
});
vi.mock("@/lib/capability-store", async () => {
  const 真 = await vi.importActual<typeof import("@/lib/capability-store")>("@/lib/capability-store");
  return { ...真, 读能力开关: (k: string) => 开关.get(k) };
});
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
vi.mock("@/lib/agent/paste-autofill", async (原) => ({
  ...(await 原<object>()),
  粘贴直写后续: async () => ({}),
}));

import { 认客户, 直写功能键, 写前确认键 } from "@/lib/agent/direct-write";
import { 处理入站消息 } from "@/packs/feishu/lib/feishu-direct";
import type { Proposal } from "@/lib/agent/proposals";
import type { ApplyResult } from "@/app/(app)/dashboard/apply";

const 卡 = (customerId: string): Proposal => ({ id: "followup-0-x", kind: "add_followup", customerId, customerName: "x", type: "微信沟通", title: "", content: "聊了报价", occurredAt: "", reason: "r" }) as unknown as Proposal;
const 号我 = "ou_eval_me";
let 我 = "";
let 序 = 0;
/** 不带身份范围的原始连接：带范围的 prisma 在请求外会看不见别人的行，拿它数「0 条」会恒真 */
const 原库 = defaultClient;
const 写卡调用: Proposal[] = [];

beforeEach(async () => {
  await resetDb();
  开关.clear();
  写卡调用.length = 0;
  开关.set("feishu-inbound", true);
  开关.set(直写功能键, true);
  const u = await prisma.user.create({ data: { email: "eval-o", name: "评估员", title: "销售", role: "SALES", password: "x", feishuOpenId: 号我 } });
  我 = u.id;
  await 原库.entMember.create({ data: { userId: 我, bizRole: "sales" } });
});
afterAll(async () => {
  await prisma.$disconnect();
});

const 建客户 = async (name: string, 联系人?: { name: string; phone?: string }, 编号?: number) => {
  const c = await prisma.customer.create({ data: { name, phone: "", salesOwnerId: 我, ...(编号 ? { customerNo: 编号 } : {}) } });
  if (联系人) await prisma.contact.create({ data: { customerId: c.id, name: 联系人.name, phone: 联系人.phone ?? null } });
  return c;
};
/** 会真往库里建一条跟进的「写卡」：若入口误写，库里跟进数会变 1 */
const 真写卡 = async (_u: unknown, c: Proposal): Promise<ApplyResult> => {
  写卡调用.push(c);
  const f = await prisma.followUp.create({ data: { customerId: (c as { customerId: string }).customerId, ownerId: 我, type: "WECHAT", title: "", content: "x" } });
  return { ok: true, message: "已记", 撤销: { kind: "add_followup", customerId: f.customerId, id: f.id } } as ApplyResult;
};
type 入参 = { 原话: string; 卡们: Proposal[] };
async function 走入口(入: 入参) {
  const 行 = await prisma.inboundCommunicationIngest.create({
    data: {
      channel: "feishu",
      externalMessageId: `ev${++序}`,
      senderExternalId: 号我,
      rawContent: JSON.stringify({ event: { message: { message_id: `om_${序}`, message_type: "text", content: JSON.stringify({ text: 入.原话 }) } } }),
      status: "pending",
    },
  });
  return 处理入站消息(行.id, { 出卡: async () => ({ 卡们: 入.卡们 }), 写卡: 真写卡, 回执发: async () => undefined as never });
}
/** 飞书真入口跑一遍：结果不是「已写入」、写卡没被调、跟进 0 条、客户 / 联系人数不增 */
async function 应拒(入: 入参) {
  const 前 = { c: await 原库.customer.count(), p: await 原库.contact.count() };
  const r = await 走入口(入);
  expect(r.结果).not.toBe("已写入");
  expect(写卡调用).toHaveLength(0);
  expect(await 原库.followUp.count()).toBe(0);
  expect(await 原库.customer.count()).toBe(前.c);
  expect(await 原库.contact.count()).toBe(前.p);
  // 判定本身（原因文案）：与入口里同一个「认客户」，入口 = 飞书
  const 判 = await 认客户({ ...入, 我, 号: (p) => p, 入口: "飞书" });
  expect(判.状态).not.toBe("唯一");
  return 判;
}

describe("飞书误写 0 条评估：应拒写的输入", () => {
  it("01 原话里没有任何客户依据（模型自己挑了一位）", async () => {
    const c = await 建客户("示例星河贸易有限公司");
    expect(await 应拒({ 原话: "今天聊了报价和交期，对方说再考虑", 卡们: [卡(c.id)] })).toEqual({ 状态: "没认出", 原因: "原话里没依据" });
  });
  it("02 两位客户重名 → 多候选，不写", async () => {
    const a = await 建客户("示例同名公司");
    await 建客户("示例同名公司");
    expect((await 应拒({ 原话: "示例同名公司报价怎么样", 卡们: [卡(a.id)] })).状态).toBe("多候选");
  });
  it("03 联系人二字名（弱依据）单独出现", async () => {
    const c = await 建客户("示例甲公司", { name: "王总" });
    await 应拒({ 原话: "王总说下周定\n报价\n第三行", 卡们: [卡(c.id)] });
  });
  it("04 联系人「张经理」（称呼 + 单姓）单独出现", async () => {
    const c = await 建客户("示例乙公司", { name: "张经理" });
    await 应拒({ 原话: "张经理说下周定", 卡们: [卡(c.id)] });
  });
  it("05 「李明天到」不认联系人李明", async () => {
    const c = await 建客户("示例丙公司", { name: "李明" });
    await 应拒({ 原话: "李明天到\n第二行\n第三行", 卡们: [卡(c.id)] });
  });
  it("06 客户编号后面紧跟数字：NO.123456 不当 NO.12345", async () => {
    const c = await 建客户("示例丁公司", undefined, 12345);
    await 应拒({ 原话: "NO.123456 今天回复了报价", 卡们: [卡(c.id)] });
  });
  it("07 时间 + 金额里的数字拼起来恰等于某座机，不算号码依据", async () => {
    const c = await 建客户("示例戊公司", { name: "赵六七", phone: "0105551234" });
    await 应拒({ 原话: "上午 010 点开会，报价 5551 元，数量 234 件\n第二行\n第三行", 卡们: [卡(c.id)] });
  });
  it("08 别人的 11 位手机里含某 7 位座机，不算", async () => {
    const c = await 建客户("示例己公司", { name: "赵六七", phone: "0123456" });
    await 应拒({ 原话: "对方手机 13800000002 回复了", 卡们: [卡(c.id)] });
  });
  it("09 两字个人客户名单独出现", async () => {
    const c = await 建客户("张伟", { name: "赵六七", phone: "13800000001" });
    await 应拒({ 原话: "张伟说下周定\n报价\n第三行", 卡们: [卡(c.id)] });
  });
  it("10 模型给的客户 id 在库里不存在（看不到 / 已删）", async () => {
    expect(await 应拒({ 原话: "示例星河贸易", 卡们: [卡("not-exist")] })).toEqual({ 状态: "没认出", 原因: "客户看不到" });
  });
  it("11 模型一次出了两张卡", async () => {
    const c = await 建客户("示例庚公司");
    await 应拒({ 原话: "示例庚公司回复了", 卡们: [卡(c.id), 卡(c.id)] });
  });
  it("12 出的不是跟进卡（计划卡）", async () => {
    const c = await 建客户("示例辛公司");
    expect(await 应拒({ 原话: "示例辛公司回复了", 卡们: [{ ...卡(c.id), kind: "add_plan" } as unknown as Proposal] })).toEqual({ 状态: "没认出", 原因: "不是一张跟进卡" });
  });
  it("13 没出卡（空数组）", async () => {
    await 建客户("示例壬公司");
    await 应拒({ 原话: "示例壬公司回复了", 卡们: [] });
  });
  it("14 直写功能开关关着", async () => {
    const c = await 建客户("示例癸公司");
    开关.set(直写功能键, false);
    expect(await 应拒({ 原话: "示例癸公司回复了", 卡们: [卡(c.id)] })).toEqual({ 状态: "没认出", 原因: "关" });
  });
  it("15 「写入前确认」开着", async () => {
    const c = await 建客户("示例子公司");
    开关.set(写前确认键, true);
    expect(await 应拒({ 原话: "示例子公司回复了", 卡们: [卡(c.id)] })).toEqual({ 状态: "要确认", 客户id: c.id, 卡id: 卡(c.id).id });
  });
  it("16 名片识别 / 切换视图的话不直写", async () => {
    const c = await 建客户("示例丑公司");
    // 飞书入口本身不带「名片 / 切换视图」标记（那是首页 AI 框的入口），这里只钉共用判定对两个标记都拒
    for (const 标记 of [{ 名片: true }, { 切换视图: true }]) {
      const 判 = await 认客户({ 原话: "示例丑公司", 卡们: [卡(c.id)], 我, 号: (p) => p, 入口: "飞书", ...标记 });
      expect(判.状态).not.toBe("唯一");
    }
    expect(await 原库.followUp.count()).toBe(0);
  });
  it("17 空原话", async () => {
    const c = await 建客户("示例寅公司");
    await 应拒({ 原话: "", 卡们: [卡(c.id)] });
  });
  it("对照（正样本）：认出唯一客户时同一入口会写 1 条，证明上面的「跟进 0 条」不是恒真", async () => {
    const c = await 建客户("示例对照公司");
    const r = await 走入口({ 原话: "示例对照公司回复了报价", 卡们: [卡(c.id)] });
    expect(r.结果).toBe("已写入");
    expect(写卡调用).toHaveLength(1);
    expect(await 原库.followUp.count()).toBe(1);
  });
});
