/**
 * 1220A amtfix ②：赢单日汇率那行的确认人姓名（T-0479 实操观察）。
 * 读项目详情取名字的名单漏了汇率行的确认人：系统管理员（不是项目成员、没有项目留痕）录汇率并锁定后，
 * 那一行写成「已不在的成员已确认」；他又去确认结算（结算确认人进了名单）后才显示姓名。
 * 真调 读项目详情；时钟用假 Date，数据全是编的。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/enterprise/field-perm", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/field-perm")>();
  return { ...m, 字段权限of: async () => (_: string) => "改" };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键, 读组织于 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 北京日, 北京日期, 北京时刻 } from "./helpers/beijing-date";
import { 登记赢单汇率, 补取赢单汇率, 录赢单汇率, 重取赢单汇率, 解锁赢单汇率, 读赢单汇率 } from "@/lib/project/order-fx-db";
type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const { 读项目详情 } = await import("@/app/(app)/projects/[id]/load");

const add = (day: string, n: number): string => 北京日(new Date(北京时刻(day).getTime() + n * 86400000));
let FRI = 北京日期(-6);
while (new Date(北京时刻(FRI).getTime() + 8 * 3600000).getUTCDay() !== 5) FRI = add(FRI, -1);
const 此刻 = (): Date => 北京时刻(`${FRI} 12:00`);
let 销售: 人, 销管: 人, 财务: 人, 管: 人, 外人: 人;
let 项目id = "";
const 造人 = async (key: string, name: string, role: string, bizRole: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  if (bizRole) await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 开财务 = async (on: boolean) => { await 写能力开关("finance-mgmt", on); await 写能力开关("payment-fx", on); };
const 进订单 = (日: Date = 此刻()) => prisma.$transaction((tx) => 登记赢单汇率(tx, 项目id, { phase: "商机" }, { phase: "订单" }, 日));

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(此刻());
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  外人 = await 造人("s2", "测试销售乙", "SALES", "sales");
  销管 = await 造人("sm", "测试销管", "MANAGER", "sales_mgr");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  const c = await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售.id } });
  const p = await prisma.project.create({ data: { name: "编造订单一", customerId: c.id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY", contractAmount: 1000, contractCurrency: "USD", settleAmount: 900000, settleCurrency: "JPY", settleStatus: "待确认" } });
  项目id = p.id;
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.useRealTimers(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(() => { vi.useRealTimers(); });

type 汇率行们 = { 结算?: { 赢单汇率?: { 行: { currency: string; 确认人: string | null; 确认于: string | null }[] } } };
const 读行 = async (u: 人) => ((await 以(u, () => 读项目详情({ ...u } as never, 项目id))) as unknown as { props: { p: 汇率行们 } }).props.p.结算?.赢单汇率?.行 ?? [];

describe("赢单日汇率行的确认人姓名", () => {
  beforeEach(async () => { await 开财务(true); await 进订单(); });
  it("系统管理员录并锁定（他不是项目成员、结算还没确认）：确认人显示他的名字，不是「已不在的成员」", async () => {
    expect(await 以(管, () => 录赢单汇率(管, 项目id, "USD", 7.2, 此刻(), { 原因: "合同约定" }))).toMatchObject({ ok: true });
    const usd = (await 读行(管)).find((r) => r.currency === "USD");
    expect(usd?.确认于).toBeTruthy();
    expect(usd?.确认人).toBe("测试管");
  });
});
