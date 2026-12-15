/**
 * T-0388 认客户五处（认客户 / 取依据 部分）：多卡、名字带空格与大小写、写入前确认带回「认出了谁」。
 * 人名、公司名全是编造的样例。不读真实今天，不写日历日期。
 */
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async () => {
  const 真 = await vi.importActual<typeof import("@/lib/capability")>("@/lib/capability");
  return { ...真, 新功能开着: (k: string) => 开关.get(k) === true };
});
vi.mock("@/lib/capability-store", async () => {
  const 真 = await vi.importActual<typeof import("@/lib/capability-store")>("@/lib/capability-store");
  return { ...真, 读能力开关: (k: string) => 开关.get(k) };
});

import { 认客户, 判直写, 原话里的依据, 直写功能键, 写前确认键 } from "@/lib/agent/direct-write";
import type { Proposal } from "@/lib/agent/proposals";

const 跟进卡 = (customerId: string, id = "followup-0-x"): Proposal => ({ id, kind: "add_followup", customerId, customerName: "x", type: "微信沟通", title: "", content: "聊了报价", occurredAt: "", reason: "r" }) as unknown as Proposal;
const 待办卡 = (customerId: string, id = "plan-1-x"): Proposal => ({ id, kind: "add_plan", customerId, customerName: "x", subject: "回访", plannedAt: "", method: "电话", reason: "r" }) as unknown as Proposal;
const 状态卡 = (customerId: string): Proposal => ({ id: "st-2-x", kind: "set_status", customerId, customerName: "x", field: "followStatus", to: "跟进中", reason: "r" }) as unknown as Proposal;
const 号 = <T extends string | null>(p: T) => p;
let 我 = "";

beforeEach(async () => {
  await resetDb();
  开关.clear();
  开关.set(直写功能键, true);
  const u = await prisma.user.create({ data: { email: "o", name: "测试员", title: "销售", role: "SALES", password: "x" } });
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
const 问 = (原话: string, 卡们: Proposal[], 入口: "首页AI框" | "飞书" = "首页AI框") => 认客户({ 原话, 卡们, 我, 号, 入口 });
const 无客 = { name: "某某公司", shortName: null, customerNo: null };

describe("多卡：恰好一张跟进卡，其余同一位客户的待办卡不挡", () => {
  it("跟进卡 + 同一位客户的待办卡 → 唯一，卡id 是跟进卡的", async () => {
    const c = await 建客户("星河贸易有限公司");
    expect(await 问("星河贸易有限公司说下周定", [待办卡(c.id), 跟进卡(c.id)])).toEqual({ 状态: "唯一", 客户id: c.id, 卡id: "followup-0-x" });
    expect(await 判直写({ 原话: "星河贸易有限公司说下周定", 卡们: [跟进卡(c.id), 待办卡(c.id), 待办卡(c.id, "plan-2-x")], 我, 号 })).toEqual({ 直写: true, 卡id: "followup-0-x" });
  });

  it("待办卡指向别的客户 → 不直写", async () => {
    const c = await 建客户("星河贸易有限公司");
    const d = await 建客户("另一家公司");
    expect((await 问("星河贸易有限公司说下周定", [跟进卡(c.id), 待办卡(d.id)])).状态).toBe("没认出");
  });

  it("出现别种写入卡（改状态）→ 不直写", async () => {
    const c = await 建客户("星河贸易有限公司");
    expect((await 问("星河贸易有限公司说下周定", [跟进卡(c.id), 状态卡(c.id)])).状态).toBe("没认出");
  });

  it("两张以上跟进卡（哪怕还带待办卡）→ 照旧不直写；没有跟进卡只有待办卡 → 不直写", async () => {
    const c = await 建客户("星河贸易有限公司");
    expect((await 问("星河贸易有限公司说下周定", [跟进卡(c.id), 跟进卡(c.id, "f2"), 待办卡(c.id)])).状态).toBe("没认出");
    expect((await 问("星河贸易有限公司说下周定", [待办卡(c.id)])).状态).toBe("没认出");
  });
});

describe("名字带空格 / 大小写 / 词边界", () => {
  it("联系人「Vishal Marlecha」：原话大小写、空格个数不同也认，依据词是库里的原名", async () => {
    const c = await 建客户("某某公司", { name: "Vishal Marlecha" });
    expect(原话里的依据("vishal   MARLECHA 说下周发货", 无客, [{ name: "Vishal Marlecha", phone: null }])).toEqual(["Vishal Marlecha"]);
    expect(await 问("vishal   MARLECHA 说下周发货", [跟进卡(c.id)])).toEqual({ 状态: "唯一", 客户id: c.id, 卡id: "followup-0-x" });
  });

  it("短英文名是别的词的一部分不算：Ali 不在 Alibaba 里；词边界上才算", () => {
    const 联 = [{ name: "Ali", phone: null }];
    expect(原话里的依据("Alibaba 的报价发来了", 无客, 联)).toEqual([]);
    expect(原话里的依据("Ali说下周发货", 无客, 联)).toEqual(["Ali"]);
    expect(原话里的依据("ali: 下周发货", 无客, 联)).toEqual(["Ali"]);
    expect(原话里的依据("Khalid 说下周发货", 无客, 联)).toEqual([]);
  });

  it("去空格后跨词拼出来的假命中不算", () => {
    // 名字「Mar Lecha」不能靠去空格认出原话里的「Marlecha」；「Vishal Marlecha」也不能认「Vishal Marle cha」
    expect(原话里的依据("Vishal Marlecha 说好的", 无客, [{ name: "Mar Lecha", phone: null }])).toEqual([]);
    expect(原话里的依据("Vishal Marle cha 说好的", 无客, [{ name: "Vishal Marlecha", phone: null }])).toEqual([]);
    expect(原话里的依据("Vishal\nMarlecha 说好的", 无客, [{ name: "Vishal Marlecha", phone: null }])).toEqual([]);
  });

  it("汉字名中间的空格照旧忽略", () => {
    expect(原话里的依据("赵 六七 说好的", 无客, [{ name: "赵六七", phone: null }])).toEqual(["赵六七"]);
  });

  it("英文客户名带空格同样回库里找得到，重名两位 → 多候选，不放宽", async () => {
    const a = await 建客户("Blue Harbor Trading");
    expect(await 问("blue  harbor trading 的人说报价", [跟进卡(a.id)])).toEqual({ 状态: "唯一", 客户id: a.id, 卡id: "followup-0-x" });
    await 建客户("Blue Harbor Trading");
    expect((await 问("blue harbor trading 的人说报价", [跟进卡(a.id)])).状态).toBe("多候选");
  });

  it("同一个英文联系人名在两位客户名下 → 多候选", async () => {
    const a = await 建客户("某某公司", { name: "Vishal Marlecha" });
    await 建客户("另一家公司", { name: "Vishal Marlecha" });
    expect((await 问("Vishal Marlecha 说下周发货", [跟进卡(a.id)])).状态).toBe("多候选");
  });
});

describe("写入前确认：认出了谁带回来，但绝不是「唯一」", () => {
  it("开着 → 状态要确认 + 客户id + 卡id；判直写 / 飞书入口都不当可直写", async () => {
    const c = await 建客户("星河贸易有限公司");
    开关.set(写前确认键, true);
    for (const 入口 of ["首页AI框", "飞书"] as const) {
      const r = await 问("星河贸易有限公司说下周定", [跟进卡(c.id), 待办卡(c.id)], 入口);
      expect(r).toEqual({ 状态: "要确认", 客户id: c.id, 卡id: "followup-0-x" });
      expect(r.状态).not.toBe("唯一");
    }
    expect(await 判直写({ 原话: "星河贸易有限公司说下周定", 卡们: [跟进卡(c.id)], 我, 号 })).toMatchObject({ 直写: false, 结果: { 状态: "要确认", 客户id: c.id } });
  });

  it("开着但认不出 / 多候选 → 照旧是没认出 / 多候选，不会被说成「要确认」", async () => {
    const a = await 建客户("同名公司");
    await 建客户("同名公司");
    开关.set(写前确认键, true);
    expect((await 问("同名公司报价", [跟进卡(a.id)])).状态).toBe("多候选");
    expect((await 问("今天聊了报价", [跟进卡(a.id)])).状态).toBe("没认出");
  });

  it("功能开关关着时，写入前确认开不开都是没认出（关）", async () => {
    const c = await 建客户("星河贸易有限公司");
    开关.set(直写功能键, false);
    开关.set(写前确认键, true);
    expect(await 问("星河贸易有限公司说下周定", [跟进卡(c.id)])).toEqual({ 状态: "没认出", 原因: "关" });
  });
});
