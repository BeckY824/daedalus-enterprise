/**
 * 首页粘贴直写的「认客户」判定（lib/agent/direct-write.ts）：认出唯一才直写；多候选 / 认不出 / 看不到 / 开关不对一律不写。
 * 真正的写入仍是卡片走 applyProposal（权限、可见、留痕在那边，见 apply-proposal.test.ts），这里只钉判定。
 */
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", () => ({ 新功能开着: (k: string) => 开关.get(k) === true }));

import { 认客户, 判直写, 原话里的依据, 像粘贴的聊天, 直写功能键, 写前确认键 } from "@/lib/agent/direct-write";
import type { Proposal } from "@/lib/agent/proposals";

const 卡 = (customerId: string): Proposal => ({ id: "followup-0-x", kind: "add_followup", customerId, customerName: "x", type: "微信沟通", title: "", content: "聊了报价", occurredAt: "", reason: "r" }) as unknown as Proposal;
const 号 = <T extends string | null>(p: T) => p;
let 我 = "";

beforeEach(async () => {
  await resetDb();
  开关.clear();
  开关.set(直写功能键, true);
  const u = await prisma.user.create({ data: { email: "o", name: "becky", title: "销售", role: "SALES", password: "x" } });
  我 = u.id;
});
afterAll(async () => {
  await prisma.$disconnect();
});

const 建客户 = async (name: string, 联系人?: { name: string; phone?: string }) => {
  const c = await prisma.customer.create({ data: { name, phone: "", salesOwnerId: 我 } });
  if (联系人) await prisma.contact.create({ data: { customerId: c.id, name: 联系人.name, phone: 联系人.phone ?? null } });
  return c;
};

describe("认客户", () => {
  it("原话里有客户名、库里只有这一位 → 唯一", async () => {
    const c = await 建客户("星河贸易有限公司");
    const r = await 认客户({ 原话: "星河贸易有限公司的王总说下周定\n报价\n第三行", 卡们: [卡(c.id)], 我, 号, 入口: "首页AI框" });
    expect(r).toEqual({ 状态: "唯一", 客户id: c.id, 卡id: "followup-0-x" });
  });

  it("联系人名 / 手机号也算依据", async () => {
    const c = await 建客户("某某公司", { name: "赵六七", phone: "13912345678" });
    expect((await 认客户({ 原话: "赵六七：好的", 卡们: [卡(c.id)], 我, 号, 入口: "首页AI框" })).状态).toBe("唯一");
    expect((await 认客户({ 原话: "对方 139 1234 5678 回复了", 卡们: [卡(c.id)], 我, 号, 入口: "飞书" })).状态).toBe("唯一");
  });

  it("重名的两位客户 → 多候选，不写", async () => {
    const a = await 建客户("同名公司");
    await 建客户("同名公司");
    const r = await 认客户({ 原话: "同名公司报价怎么样", 卡们: [卡(a.id)], 我, 号, 入口: "首页AI框" });
    expect(r.状态).toBe("多候选");
  });

  it("原话里没有任何依据（模型自己挑的）→ 没认出", async () => {
    const c = await 建客户("星河贸易有限公司");
    expect(await 认客户({ 原话: "今天聊了报价和交期，对方说再考虑", 卡们: [卡(c.id)], 我, 号, 入口: "首页AI框" })).toEqual({ 状态: "没认出", 原因: "原话里没依据" });
  });

  it("客户看不到 / 已不在 → 没认出，不写", async () => {
    expect(await 认客户({ 原话: "星河贸易", 卡们: [卡("nope")], 我, 号, 入口: "首页AI框" })).toEqual({ 状态: "没认出", 原因: "客户看不到" });
  });

  it("多张卡 / 不是跟进卡 → 不写", async () => {
    const c = await 建客户("星河贸易有限公司");
    expect((await 认客户({ 原话: "星河贸易有限公司", 卡们: [卡(c.id), 卡(c.id)], 我, 号, 入口: "首页AI框" })).状态).toBe("没认出");
    expect((await 认客户({ 原话: "星河贸易有限公司", 卡们: [{ ...卡(c.id), kind: "add_plan" } as unknown as Proposal], 我, 号, 入口: "首页AI框" })).状态).toBe("没认出");
  });

  it("功能开关关 = 与 main 一致，不写", async () => {
    const c = await 建客户("星河贸易有限公司");
    开关.set(直写功能键, false);
    expect(await 认客户({ 原话: "星河贸易有限公司", 卡们: [卡(c.id)], 我, 号, 入口: "首页AI框" })).toEqual({ 状态: "没认出", 原因: "关" });
  });

  it("「写入前确认」开着 → 回到现有确认卡，不写", async () => {
    const c = await 建客户("星河贸易有限公司");
    开关.set(写前确认键, true);
    expect(await 认客户({ 原话: "星河贸易有限公司", 卡们: [卡(c.id)], 我, 号, 入口: "首页AI框" })).toEqual({ 状态: "没认出", 原因: "要确认" });
  });

  it("切换视图 / 名片识别不直写", async () => {
    const c = await 建客户("星河贸易有限公司");
    expect((await 认客户({ 原话: "星河贸易有限公司", 卡们: [卡(c.id)], 我, 号, 入口: "首页AI框", 切换视图: true })).状态).toBe("没认出");
    expect((await 认客户({ 原话: "星河贸易有限公司", 卡们: [卡(c.id)], 我, 号, 入口: "首页AI框", 名片: true })).状态).toBe("没认出");
  });

  it("判直写：唯一才带卡 id", async () => {
    const c = await 建客户("星河贸易有限公司");
    expect(await 判直写({ 原话: "星河贸易有限公司", 卡们: [卡(c.id)], 我, 号 })).toEqual({ 直写: true, 卡id: "followup-0-x" });
  });
});

describe("纯函数", () => {
  it("依据：短名（1 字）和不足 7 位的数字不算", () => {
    expect(原话里的依据("王 138", { name: "王", shortName: null, customerNo: null }, [{ name: "王", phone: "1380000" }])).toEqual([]);
  });
  it("像粘贴的聊天：三行以上、六十字以上", () => {
    expect(像粘贴的聊天("a\nb")).toBe(false);
    expect(像粘贴的聊天(`${"字".repeat(30)}\n${"字".repeat(30)}\n三`)).toBe(true);
  });
});
