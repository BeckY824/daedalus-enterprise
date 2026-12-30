/**
 * T-0696 审后必改（三个开关都开）：
 *   一、藏底价的人（销售管理、组员不论角色、按结算金额的负责人本人）整张提成卡、整份项目详情里没有底价、溢价、两段提成、两个比例，合计照给
 *   二、按底价提成的负责人本人在订单阶段从提成卡、头部标记、补填框都能填，隐底价关着也一样（E-1540 第 5 条）；别人没有入口、直接调也拒；财务只补空的
 * 数据都是编的，不依赖日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 可标已开票键 } from "@/lib/enterprise/org-core";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 默认组织规则 } from "@/lib/project/org-rules";
import { 本人填过底价话, 隐底价不能写底价话, 订单底价谁填话, 填数对不上话 } from "@/lib/project/settle-words";
import { 项目结算可见 } from "@/app/(app)/customers/[id]/history-data";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 存项目底价 } from "@/packs/finance/ui/projects/commission-actions";
import { 补填项目底价 } from "@/app/(app)/projects/actions";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 负责人: 人, 销管: 人, 销售组员: 人, 别角色组员: 人, 别的销售: 人, 财务: 人, 管: 人;
let 项目id = "";

const 造人 = async (key: string, name: string, bizRole: string, 补: object = {}): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...补 } });
  return { id: u.id, name, email: `${key}@x`, role: "SALES", title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 详情 = async (u: 人) => {
  const r = await 以(u, () => 读项目详情(mocks.user as never, 项目id));
  if (r.种 !== "有") throw new Error(`${u.name} 读不到：${r.种}`);
  return r.props;
};
const 设口径 = async (结算金额: boolean) => {
  await setSetting("entCommissionRatesByUser", { [负责人.id]: { 底价比例: 2.37, 溢价比例: 31.9, ...(结算金额 ? { 口径: "结算金额", 结算金额比例: 5 } : {}) } });
  invalidateSettingsCache();
};
// 成交 120077、底价 73123：溢价 46954，底价提成 1733.02，溢价提成 14978.33，合计 16711.35
const 合计 = 16711.35;
const 不许出现 = [73123, 46954, 1733.02, 14978.33, 2.37, 31.9];
const 露了 = (x: unknown) => { const 字 = JSON.stringify(x); return 不许出现.filter((n) => new RegExp(`(?<![\\w.])${String(n).replace(".", "\\.")}(?![\\w.])`).test(字)); };
const 填好底价 = (固定 = false) => prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 73123, basePriceCurrency: "CNY", ...(固定 ? { fixedAt: new Date(0), fixedDeal: 120077, fixedBase: 73123, fixedRateBase: 2.37, fixedRatePremium: 31.9, fixedTotal: 合计 } : {}) } });
const 底价现值 = async () => (await prisma.entCommission.findUnique({ where: { projectId: 项目id } }))?.basePrice ?? null;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  销管 = await 造人("sm", "测试销管", "sales_mgr");
  负责人 = await 造人("own", "测试负责人", "sales", { managerId: 销管.id });
  销售组员 = await 造人("ms", "测试销售组员", "sales");
  别角色组员 = await 造人("mo", "测试项目组员", "project_ops");
  别的销售 = await 造人("os", "测试别的销售", "sales");
  财务 = await 造人("fin", "测试财务", "admin");
  管 = await 造人("dir", "测试总管理", "director");
  开票列表财务.add(财务.id);
  await setSetting(可标已开票键, [财务.id]);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting("orgRules", { ...默认组织规则, 节点推进: { 开: true, 必填: { 方案敲定: ["底价"], 生产备货: ["底价"] }, 生效于: new Date(0).toISOString() } });
  for (const k of ["finance-mgmt", "settle-pick", "settle-base-off"]) await 写能力开关(k, true);
  const c = await prisma.customer.create({ data: { name: "编造客户", phone: "13900000001", salesOwnerId: 负责人.id } });
  项目id = (await prisma.project.create({ data: { name: "编造订单", customerId: c.id, ownerId: 负责人.id, creatorId: 负责人.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY", contractAmount: 120077, contractCurrency: "CNY" } })).id;
  for (const u of [销售组员, 别角色组员]) await prisma.projectMember.create({ data: { projectId: 项目id, userId: u.id, inviteStatus: "JOINED" } });
  await setSetting("entCommissionRatesByUser", {});
  await 设口径(false);
  忘掉企业版范围();
  await 详情(负责人); // 卡点字典第一次读会补写，只读的财务先读会被拦：先由负责人热一次
});
afterEach(() => { vi.unstubAllEnvs(); 开票列表财务.delete(财务.id); invalidateSettingsCache(); 清能力缓存(); 忘掉企业版范围(); });

describe("一、藏底价的人拿不到底价，也反推不出", () => {
  it.each([["未固定", false], ["已固定", true]])("%s：销售管理、销售组员、非销售组员，整张卡和整份详情都不带；合计和每人金额与财务看到的相同", async (_名, 固定) => {
    await 填好底价(固定);
    const 财 = (await 详情(财务)).p.提成!;
    expect((固定 ? 财.实际 : 财.预估)?.合计, "财务照看明细").toBe(合计);
    expect(露了(财), "对照：这个查法对财务那份查得出").toEqual(固定 ? 不许出现 : expect.arrayContaining(不许出现));
    for (const u of [销管, 销售组员, 别角色组员]) {
      const props = await 详情(u);
      const 卡 = props.p.提成!;
      expect(露了(卡), u.name).toEqual([]);
      expect(露了(props), `${u.name} 整份详情`).toEqual([]);
      expect(卡, u.name).toMatchObject({ 隐底价: true, 项目底价: null, 比例: null, 单设: null, 预估: null, 实际: null, 能填底价: false });
      expect(固定 ? 卡.结算金额实际?.合计 : 卡.预估合计, u.name).toBe(合计);
      expect(卡.每人.map((x) => x.金额), u.name).toEqual(财.每人.map((x) => x.金额));
      expect(props.p.结算?.底价, u.name).toBeNull();
      expect(await 以(u, () => 项目结算可见(u as never, 项目id)), u.name).toEqual({ 金额: true, 底价: false });
    }
    for (const u of [负责人, 管]) expect((await 详情(u)).p.提成?.项目底价, u.name).toBe(73123);
  });

  it.each([["未固定", false], ["已固定（换口径前按底价固定）", true]])("%s：按结算金额的负责人本人同样不带，合计与财务相同", async (_名, 固定) => {
    await 填好底价(固定);
    await 设口径(true);
    const props = await 详情(负责人), 财 = (await 详情(财务)).p.提成!;
    expect(露了(props)).toEqual([]);
    const 卡 = props.p.提成!;
    expect(固定 ? 卡.结算金额实际?.合计 : 卡.结算金额预估?.合计).toBe(固定 ? 财.实际!.合计 : 财.结算金额预估!.合计);
  });

  it("商机阶段过了配底价的节点没填：藏底价的人头部不标，负责人本人和财务、系统管理员照标；隐底价关着都标", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { phase: "商机", node: "成交推进", contractAmount: null, contractCurrency: null } });
    for (const u of [销管, 销售组员, 别角色组员]) expect((await 详情(u)).p.底价提示, u.name).toBeNull();
    expect((await 详情(负责人)).p.底价提示).toEqual({ 能填: true });
    for (const u of [财务, 管]) expect((await 详情(u)).p.底价提示, u.name).toEqual({ 能填: false });
    await 写能力开关("settle-base-off", undefined);
    for (const u of [销管, 销售组员, 别角色组员]) expect((await 详情(u)).p.底价提示, u.name).toEqual({ 能填: false });
  });

  it("隐底价关着：销售管理、组员照旧看到底价和明细，卡上没有新加的格（和改前一样）", async () => {
    await 填好底价();
    await 写能力开关("settle-base-off", undefined);
    for (const u of [销管, 销售组员, 别角色组员, 负责人]) {
      const 卡 = (await 详情(u)).p.提成!;
      expect(卡, u.name).toMatchObject({ 项目底价: 73123, 比例: { 底价比例: 2.37, 溢价比例: 31.9 }, 单设: "全部", 预估: { 合计 } });
      for (const k of ["隐底价", "预估合计", ...(u === 负责人 ? [] : ["本人填"])]) expect(卡, u.name).not.toHaveProperty(k);
    }
  });
});

describe("二、订单阶段由按底价提成的负责人本人填", () => {
  it("提成卡、头部标记、补填框都给入口；照页面给的「看到的」和币种，提成卡和补填框都存得成", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { settleAmount: 9000, settleCurrency: "USD", settleStatus: "待确认" } });
    const { p } = await 详情(负责人);
    expect(p.提成).toMatchObject({ 能填底价: true, 本人填: { 币: "USD", 看到的: { 结算币种: "USD", 底价: null, 底价币种: null } } });
    expect(p.底价提示).toEqual({ 能填: true, 本人: true });
    expect(p.必填?.底价).toMatchObject({ 能填: true, 话: expect.stringContaining("结算底价") });
    const { 币, 看到的 } = p.提成!.本人填!;
    expect(await 以(负责人, () => 存项目底价(项目id, 5000, 看到的, null, 币))).toMatchObject({ ok: true, 变了: true });
    expect(await prisma.entCommission.findUnique({ where: { projectId: 项目id } })).toMatchObject({ basePrice: 5000, basePriceCurrency: "USD" });
    // 结算没确认、成交还按合同 CNY：填的就是 USD，不催他按 CNY 重填
    expect((await 详情(负责人)).p.提成?.提示).toBeUndefined();
    await prisma.entCommission.deleteMany({});
    expect(await 以(负责人, () => 补填项目底价(项目id, 6000, "USD", { 结算币种: p.结算!.币种, 底价: null, 底价币种: null }))).toMatchObject({ ok: true, 变了: true });
    expect(await 底价现值()).toBe(6000);
  });

  it("页面打开后换了结算币种、或按别的币种填：拒，不写", async () => {
    const { 币, 看到的 } = (await 详情(负责人)).p.提成!.本人填!;
    expect(await 以(负责人, () => 存项目底价(项目id, 5000, 看到的, null, "USD"))).toMatchObject({ ok: false, error: expect.stringContaining("USD") });
    await prisma.project.update({ where: { id: 项目id }, data: { settleAmount: 9000, settleCurrency: "USD", settleStatus: "待确认" } });
    expect(await 以(负责人, () => 存项目底价(项目id, 5000, 看到的, null, 币))).toEqual({ ok: false, error: 填数对不上话 });
    expect(await 以(负责人, () => 补填项目底价(项目id, 5000, 币, 看到的))).toEqual({ ok: false, error: 填数对不上话 });
    expect(await 底价现值()).toBeNull();
  });

  const 三处都没有 = async (u: 人) => {
    const { p } = await 详情(u);
    expect(p.提成?.能填底价 ?? false, `${u.name} 提成卡`).toBe(false);
    expect(p.提成 ?? {}, `${u.name} 提成卡`).not.toHaveProperty("本人填");
    expect(p.底价提示?.能填 ?? false, `${u.name} 头部`).toBe(false);
    expect(p.必填?.底价?.能填 ?? false, `${u.name} 补填框`).toBe(false);
  };
  const 直接调 = (u: 人) => 以(u, () => 存项目底价(项目id, 5000, { 结算币种: null, 底价: null, 底价币种: null }, null, "CNY"));

  it("销售管理、组员、按结算金额的负责人：三处都没入口，直接调被拒（原因是底价已隐藏）；别的销售看不到项目，也拒", async () => {
    for (const u of [销管, 销售组员, 别角色组员]) {
      await 三处都没有(u);
      expect(await 直接调(u), u.name).toEqual({ ok: false, error: 隐底价不能写底价话 });
    }
    expect((await 以(别的销售, () => 读项目详情(mocks.user as never, 项目id))).种).not.toBe("有");
    expect(await 直接调(别的销售)).toMatchObject({ ok: false, error: expect.stringMatching(/项目/) });
    await 设口径(true);
    await 三处都没有(负责人);
    expect(await 直接调(负责人)).toEqual({ ok: false, error: 隐底价不能写底价话 });
    expect(await 底价现值()).toBeNull();
  });

  it("没填时财务能补；隐底价关着：负责人本人三处都有入口、直接调也成，填过后财务被拒；别人仍没入口（E-1540 第 5 条）", async () => {
    expect(await 直接调(财务)).toMatchObject({ ok: true, 变了: true });
    await prisma.entCommission.deleteMany({});
    await 写能力开关("settle-base-off", undefined);
    for (const u of [销管, 销售组员, 别角色组员]) {
      await 三处都没有(u);
      expect(await 直接调(u), u.name).toEqual({ ok: false, error: 订单底价谁填话 });
    }
    expect((await 详情(财务)).p.底价提示).toEqual({ 能填: true });
    const { p } = await 详情(负责人);
    expect(p.提成).toMatchObject({ 能填底价: true, 本人填: { 币: "CNY" } });
    expect(p.底价提示).toEqual({ 能填: true, 本人: true });
    expect(p.必填?.底价).toMatchObject({ 能填: true });
    expect(await 直接调(负责人)).toMatchObject({ ok: true, 变了: true });
    expect(await 以(财务, () => 存项目底价(项目id, 6000, { 结算币种: null, 底价: 5000, 底价币种: "CNY" }, null, "CNY"))).toEqual({ ok: false, error: 本人填过底价话 });
  });
});
