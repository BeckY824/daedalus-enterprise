/**
 * 首页粘贴直写的「认客户」判定（lib/agent/direct-write.ts）：认出唯一才直写；多候选 / 认不出 / 看不到 / 开关不对一律不写。
 * 真正的写入仍是卡片走 applyProposal（权限、可见、留痕在那边，见 apply-proposal.test.ts），这里只钉判定。
 */
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";

const 开关 = new Map<string, boolean>();
let 走真授权 = false;
vi.mock("@/lib/capability", async () => {
  const 真 = await vi.importActual<typeof import("@/lib/capability")>("@/lib/capability");
  return { ...真, 新功能开着: (k: string) => (走真授权 ? 真.新功能开着(k) : 开关.get(k) === true) };
});
vi.mock("@/lib/capability-store", async () => {
  const 真 = await vi.importActual<typeof import("@/lib/capability-store")>("@/lib/capability-store");
  return { ...真, 读能力开关: (k: string) => 开关.get(k) };
});

import { 注入授权读取, 注入开关读取 } from "@/lib/capability";
import { 认客户, 判直写, 原话里的依据, 是弱联系人名, 直写功能键, 写前确认键 } from "@/lib/agent/direct-write";
import { 像粘贴的聊天 } from "@/lib/paste-key";
import type { Proposal } from "@/lib/agent/proposals";

const 卡 = (customerId: string): Proposal => ({ id: "followup-0-x", kind: "add_followup", customerId, customerName: "x", type: "微信沟通", title: "", content: "聊了报价", occurredAt: "", reason: "r" }) as unknown as Proposal;
const 号 = <T extends string | null>(p: T) => p;
let 我 = "";

beforeEach(async () => {
  await resetDb();
  开关.clear();
  走真授权 = false;
  开关.set(直写功能键, true);
  const u = await prisma.user.create({ data: { email: "o", name: "测试员", title: "销售", role: "SALES", password: "x" } });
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
    // 认出了谁带回来（飞书落待挑页要用），但状态不是「唯一」：谁都不能据此直写
    expect(await 认客户({ 原话: "星河贸易有限公司", 卡们: [卡(c.id)], 我, 号, 入口: "首页AI框" })).toEqual({ 状态: "要确认", 客户id: c.id, 卡id: "followup-0-x" });
  });

  it("切换视图 / 名片识别不直写", async () => {
    const c = await 建客户("星河贸易有限公司");
    expect((await 认客户({ 原话: "星河贸易有限公司", 卡们: [卡(c.id)], 我, 号, 入口: "首页AI框", 切换视图: true })).状态).toBe("没认出");
    expect((await 认客户({ 原话: "星河贸易有限公司", 卡们: [卡(c.id)], 我, 号, 入口: "首页AI框", 名片: true })).状态).toBe("没认出");
  });

  it("号码依据按原话里的每一段号码整段相等：时间 + 金额拼起来恰等于某座机，不算", async () => {
    // 座机 0105551234：原话里 010、5551、234 分散在时间和金额里，连成一串才等于它
    const c = await 建客户("某某公司", { name: "赵六七", phone: "0105551234" });
    const 原话 = "上午 010 点开会，报价 5551 元，数量 234 件\n第二行\n第三行";
    expect(原话里的依据(原话, { name: "某某公司", shortName: null, customerNo: null }, [{ name: "赵六七", phone: "0105551234" }])).toEqual([]);
    expect((await 认客户({ 原话, 卡们: [卡(c.id)], 我, 号, 入口: "首页AI框" })).状态).toBe("没认出");
  });

  it("号码依据：别人 11 位手机里含某 7 位座机，不算；整段相等（含 +86 / 分隔）才算", () => {
    const 客 = { name: "某某公司", shortName: null, customerNo: null };
    expect(原话里的依据("对方手机 13901234567 回复了", 客, [{ name: "赵六七", phone: "0123456" }])).toEqual([]);
    expect(原话里的依据("对方 +86 139-0123-4567 回复了", 客, [{ name: "赵六七", phone: "13901234567" }])).toEqual(["13901234567"]);
    expect(原话里的依据("座机 010-5551234 回复了", 客, [{ name: "赵六七", phone: "0105551234" }])).toEqual(["0105551234"]);
  });

  it("二字联系人名 / 带称呼的单姓：单独唯一也不直写", async () => {
    const c = await 建客户("某某公司", { name: "王总" });
    expect((await 认客户({ 原话: "王总说下周定\n报价\n第三行", 卡们: [卡(c.id)], 我, 号, 入口: "首页AI框" })).状态).toBe("没认出");
    const d = await 建客户("另一家公司", { name: "张经理" });
    expect((await 认客户({ 原话: "张经理说下周定", 卡们: [卡(d.id)], 我, 号, 入口: "首页AI框" })).状态).toBe("没认出");
  });

  it("「李明天到」不认李明；李明 + 客户名同时出现且指向同一客户才算", async () => {
    const c = await 建客户("星河贸易有限公司", { name: "李明" });
    expect((await 认客户({ 原话: "李明天到\n第二行\n第三行", 卡们: [卡(c.id)], 我, 号, 入口: "首页AI框" })).状态).toBe("没认出");
    expect((await 认客户({ 原话: "星河贸易有限公司的李明说下周到", 卡们: [卡(c.id)], 我, 号, 入口: "首页AI框" })).状态).toBe("唯一");
  });

  it("三字联系人名照旧可单独作依据", async () => {
    const c = await 建客户("某某公司", { name: "赵六七" });
    expect((await 认客户({ 原话: "赵六七说好的", 卡们: [卡(c.id)], 我, 号, 入口: "首页AI框" })).状态).toBe("唯一");
  });

  it("弱名判定", () => {
    expect([是弱联系人名("李明"), 是弱联系人名("王总"), 是弱联系人名("张经理"), 是弱联系人名("赵六七"), 是弱联系人名("欧阳娜娜")]).toEqual([true, true, true, false, false]);
  });

  it("客户名 + 三字联系人名同时出现、都指向这一位 → 唯一", async () => {
    // 联系人名「赵六七」属于这位客户，客户名唯一；另一位客户同名联系人不存在 → 各依据都是 1 个或 0 个
    const c = await 建客户("星河贸易有限公司", { name: "赵六七" });
    expect((await 认客户({ 原话: "星河贸易有限公司 赵六七 说好的", 卡们: [卡(c.id)], 我, 号, 入口: "首页AI框" })).状态).toBe("唯一");
  });

  it("客户编号（NO.xxxxx）能认到唯一客户", async () => {
    const c = await 建客户("某某公司", undefined, 12);
    expect(await 认客户({ 原话: "NO.00012 今天回复了报价", 卡们: [卡(c.id)], 我, 号, 入口: "首页AI框" })).toEqual({ 状态: "唯一", 客户id: c.id, 卡id: "followup-0-x" });
  });

  it("编号后面紧跟数字不算：NO.123456 不当 NO.12345", async () => {
    const c = await 建客户("某某公司", undefined, 12345);
    expect((await 认客户({ 原话: "NO.123456 今天回复了报价", 卡们: [卡(c.id)], 我, 号, 入口: "首页AI框" })).状态).toBe("没认出");
    expect((await 认客户({ 原话: "NO.12345，今天回复了报价", 卡们: [卡(c.id)], 我, 号, 入口: "首页AI框" })).状态).toBe("唯一");
  });

  it("两字个人客户名 / 带称呼的简称不单独作强依据；与号码同时出现则认", async () => {
    const c = await 建客户("张伟", { name: "赵六七", phone: "13912345678" });
    expect((await 认客户({ 原话: "张伟说下周定\n报价\n第三行", 卡们: [卡(c.id)], 我, 号, 入口: "首页AI框" })).状态).toBe("没认出");
    expect((await 认客户({ 原话: "张伟 13912345678 说下周定", 卡们: [卡(c.id)], 我, 号, 入口: "首页AI框" })).状态).toBe("唯一");
    const d = await prisma.customer.create({ data: { name: "星河贸易有限公司", shortName: "王总", phone: "", salesOwnerId: 我 } });
    expect((await 认客户({ 原话: "王总说下周定", 卡们: [卡(d.id)], 我, 号, 入口: "首页AI框" })).状态).toBe("没认出");
  });

  it("写前确认开关不经授权层：按授权模式只启用直写键，打开确认开关后不直写", async () => {
    const c = await 建客户("星河贸易有限公司");
    const 旧企业 = process.env.CRM_ENTERPRISE;
    process.env.CRM_ENTERPRISE = "1";
    走真授权 = true;
    const 还原 = [
      注入授权读取(() => ({ 状态: "有效", 授权: { 版本: 1, 客户: "t", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: [直写功能键], 签发时间: "x" } })),
      注入开关读取((k) => 开关.get(k)),
    ];
    try {
      开关.set(写前确认键, true);
      // 认出了谁带回来（飞书落待挑页要用），但状态不是「唯一」：谁都不能据此直写
    expect(await 认客户({ 原话: "星河贸易有限公司", 卡们: [卡(c.id)], 我, 号, 入口: "首页AI框" })).toEqual({ 状态: "要确认", 客户id: c.id, 卡id: "followup-0-x" });
      开关.set(写前确认键, false);
      expect((await 认客户({ 原话: "星河贸易有限公司", 卡们: [卡(c.id)], 我, 号, 入口: "首页AI框" })).状态).toBe("唯一");
    } finally {
      还原.forEach((f) => f());
      if (旧企业 === undefined) delete process.env.CRM_ENTERPRISE;
      else process.env.CRM_ENTERPRISE = 旧企业;
    }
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
