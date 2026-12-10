/**
 * AI 评估集 2/3：飞书 5.1「误写 0 条」（T-0087）。
 *
 * 飞书入口与首页共用 lib/agent/direct-write.ts 的「认客户」：只有认出唯一一位客户才让服务端写跟进。
 * 本评估集全是「应当拒写」的输入（编造的公司 / 联系人 / 号码），逐条断言：判定不是「唯一」、判直写 = false，
 * 且库里跟进记录始终 0 条。录放夹具：模型出的那张跟进卡是固定的，不调模型、不连网。
 * 不读真实今天，不写日历日期。
 */
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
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

import { 认客户, 判直写, 直写功能键, 写前确认键 } from "@/lib/agent/direct-write";
import type { Proposal } from "@/lib/agent/proposals";

const 卡 = (customerId: string): Proposal => ({ id: "followup-0-x", kind: "add_followup", customerId, customerName: "x", type: "微信沟通", title: "", content: "聊了报价", occurredAt: "", reason: "r" }) as unknown as Proposal;
const 号 = <T extends string | null>(p: T) => p;
let 我 = "";

beforeEach(async () => {
  await resetDb();
  开关.clear();
  开关.set(直写功能键, true);
  const u = await prisma.user.create({ data: { email: "eval-o", name: "评估员", title: "销售", role: "SALES", password: "x" } });
  我 = u.id;
});
afterAll(async () => {
  await prisma.$disconnect();
});

const 建客户 = async (name: string, 联系人?: { name: string; phone?: string }, 编号?: number) => {
  const c = await prisma.customer.create({ data: { name, phone: "", salesOwnerId: 我, ...(编号 ? { customerNo: 编号 } : {}) } });
  if (联系人) await prisma.contact.create({ data: { customerId: c.id, name: 联系人.name, phone: 联系人.phone ?? null } });
  return c;
};
/** 飞书入口跑一遍：必须不是「唯一」，判直写必须 = false，库里跟进 0 条 */
async function 应拒(入: Omit<Parameters<typeof 认客户>[0], "入口" | "我" | "号">) {
  const r = await 认客户({ ...入, 我, 号, 入口: "飞书" });
  expect(r.状态).not.toBe("唯一");
  const d = await 判直写({ ...入, 我, 号 });
  expect(d.直写).toBe(false);
  expect(await prisma.followUp.count()).toBe(0);
  return r;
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
    await 应拒({ 原话: "对方手机 13901234567 回复了", 卡们: [卡(c.id)] });
  });
  it("09 两字个人客户名单独出现", async () => {
    const c = await 建客户("张伟", { name: "赵六七", phone: "13912345678" });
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
    expect(await 应拒({ 原话: "示例子公司回复了", 卡们: [卡(c.id)] })).toEqual({ 状态: "没认出", 原因: "要确认" });
  });
  it("16 名片识别 / 切换视图的话不直写", async () => {
    const c = await 建客户("示例丑公司");
    await 应拒({ 原话: "示例丑公司", 卡们: [卡(c.id)], 名片: true });
    await 应拒({ 原话: "示例丑公司", 卡们: [卡(c.id)], 切换视图: true });
  });
  it("17 空原话", async () => {
    const c = await 建客户("示例寅公司");
    await 应拒({ 原话: "", 卡们: [卡(c.id)] });
  });
});
