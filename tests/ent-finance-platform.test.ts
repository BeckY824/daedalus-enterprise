/**
 * 平台单和结算批次（T-1056）：谁能做什么、验算表里平台那几行、作废批次、到账、取消、不能彻底删、对账导出和 AI 不答「没开票」、开关关着照旧。
 * 测试数据都是编的；时间用注入的固定毫秒数。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
const 闸 = vi.hoisted(() => ({ 前: null as null | (() => Promise<void>) }));
// 只拦下一次开写事务（一次性），用来定两笔的先后
vi.mock("@/lib/check-then-write", async (原) => {
  const m = await 原<typeof import("@/lib/check-then-write")>();
  return { ...m, 查完再写: async (...a: Parameters<typeof m.查完再写>) => { const 停 = 闸.前; 闸.前 = null; if (停) await 停(); return m.查完再写(...a); } };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日 } from "./helpers/beijing-date";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 指定人键 } from "@/lib/enterprise/finance-people-core";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import * as 动 from "@/packs/finance/ui/projects/id/finance/platform-actions";
import { 确认回款 } from "@/packs/finance/lib/proof-db";
import { 记回款 } from "@/packs/finance/ui/projects/payment-actions";
import { 不能彻底删话, 进了批次话 } from "@/lib/enterprise/confirmed-payment-guard";
import { 批次作废不能确认话 } from "@/lib/project/finance-board/states";
import { 应收of, 拆老单, 分 } from "@/packs/finance/lib/board/money";
import { 财务免了 } from "@/lib/project/finance-board/required-slots";
import { 导出核对表 } from "@/packs/finance/lib/recon-export";
import { 比对核对表, 读核对表, 平台单开票不写话 } from "@/packs/finance/lib/recon-import";
import { 写xlsx } from "@/lib/xlsx-write";
import { 填表 } from "./helpers/recon-seed";
import { 读财务必填 } from "@/packs/finance/lib/board/gate-db";
import { 平台单提示 } from "@/lib/project/finance-board/required-slots";
import { 换平台开票字, 批次分表 } from "@/packs/finance/lib/board/platform-show";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 销售: 人, 别人: 人, 主管: 人, 只读: 人, 财务: 人, 管: 人, 生产: 人, 发运: 人, 客户id = "";
const T0 = 1_900_000_000_000, 天 = 86_400_000;
const 今 = 北京日(new Date(T0));
const 造人 = async (key: string, role: string, bizRole: string, 补: Record<string, unknown> = {}): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...补 } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 以 = async <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; try { return await 以谁的身份(u.id, fn); } finally { mocks.user = { ...管 }; } };
const 开 = async (板块: boolean) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", 板块); await 写能力开关("finance-proof", true); await 写能力开关("invoice-by-amount", true); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(T0);
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "ADMIN", "director");
  主管 = await 造人("up", "MANAGER", "sales_mgr");
  销售 = await 造人("s1", "SALES", "sales", { managerId: 主管.id });
  别人 = await 造人("s2", "SALES", "sales");
  只读 = await 造人("ro", "SALES", "admin");
  财务 = await 造人("fin", "SALES", "admin");
  生产 = await 造人("pd", "SALES", "sales"); 发运 = await 造人("sh", "SALES", "sales");
  mocks.user = { ...管 };
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务.id]);
  await setSetting(指定人键, { 生产: [生产.id], 发运: [发运.id] });
  await prisma.projectExceptionCategory.createMany({ data: [{ id: "dispute-cancel", name: "纠纷取消" }, { id: "void", name: "作废" }] });
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  忘掉企业版范围();
  await 开(true);
  await 记启用时间(new Date(T0 - 天));
  invalidateSettingsCache();
});
afterEach(() => { vi.useRealTimers(); 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

const 项目 = async (名 = "编造订单", 补: Record<string, unknown> = {}) => {
  const p = await prisma.project.create({ data: { name: 名, customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "商机", node: "签订合同", ...补 } });
  忘掉企业版范围();
  return p.id;
};
const 成 = async <T extends { ok: boolean; error?: string }>(r: Promise<T>): Promise<T> => { const x = await r; expect(x.error).toBeUndefined(); return x; };
/** 单位万：订单金额按「万」原样当元存，算法不看单位 */
const 平台单 = async (额: number, 币 = "CNY", 名?: string, 补: Record<string, unknown> = {}) => {
  const id = await 项目(名 ?? `编造订单${额}`, 补);
  await 成(以(销售, () => 动.标平台单Action(id, true)));
  await 成(以(销售, () => 动.填订单金额Action(id, { amount: 额, currency: 币 })));
  return id;
};
const 建批 = async (ids: string[], 补: Record<string, unknown> = {}) => (await 成(以(财务, () => 动.建批次Action({ platform: "编造平台甲", currency: "CNY", projectIds: ids, ...补 })))) as { ok: true; id: string };
const 笔数 = (批: string) => prisma.entPlatformReceipt.count({ where: { settleId: 批 } });
const 到账 = async (批: string, 额: number, 流水?: string) => {
  const 看到笔数 = await 笔数(批);
  const r = (await 成(以(财务, () => 动.登记到账Action(批, { amount: 额, currency: "CNY", paidAt: 今, receiptNo: 流水, 看到笔数 })))) as { ok: true; id: string };
  await 成(以(财务, () => 动.确认到账Action(r.id)));
  return r.id;
};
/** 页面结清框里摆着的那几个数 */
const 看到 = async (批: string) => { const b = (await 以(财务, () => 动.读平台总账Action()))!.批次.find((x) => x.id === 批)!; return { 单数: b.订单.length, 应收: b.应收, 已收: b.已收 }; };
const 结清 = async (批: string) => { const 数 = await 看到(批); return 成(以(财务, () => 动.结清批次Action(批, 数))); };
const 合计 = async () => (await 以(财务, () => 动.读平台总账Action()))!.合计.map(({ 应收, 已收, 待结算, 待结转 }) => ({ 应收, 已收, 待结算, 待结转 }));
const 行 = (应收: number, 已收: number, 待结算: number, 待结转: number) => [{ 应收, 已收, 待结算, 待结转 }];

describe("验算表里平台那几行", () => {
  it("第一批订单 20 到账 18；加第二批 10 到账 12；加第三批 15 到账 14 确认优惠 1", async () => {
    const 一 = await 建批([await 平台单(20)]);
    await 到账(一.id, 18); await 结清(一.id);
    expect(await 合计()).toEqual(行(20, 18, 0, 2));
    const 二 = await 建批([await 平台单(10)]);
    await 到账(二.id, 12); await 结清(二.id);
    expect(await 合计()).toEqual(行(30, 30, 0, 0));
    const 三 = await 建批([await 平台单(15)]);
    await 成(以(财务, () => 动.填优惠Action(三.id, { amount: 1 })));
    await 成(以(财务, () => 动.确认优惠Action(三.id, 1)));
    await 到账(三.id, 14); await 结清(三.id);
    expect(await 合计()).toEqual(行(44, 44, 0, 0));
  });
  it("订单 20 退货 5 到账 15：负责人填，财务确认了才减", async () => {
    const p = await 平台单(20), b = await 建批([p]);
    await 成(以(销售, () => 动.填退货Action(b.id, p, 5)));
    expect((await 合计())[0].应收).toBe(20);
    await 成(以(财务, () => 动.确认退货Action(b.id, p, 5)));
    expect(await 以(销售, () => 动.填退货Action(b.id, p, 1))).toMatchObject({ ok: false });
    await 到账(b.id, 15); await 结清(b.id);
    expect(await 合计()).toEqual(行(15, 15, 0, 0));
  });
  it("没进批次的 10 列待结算；进批开票 18 没到账，20 仍待结算", async () => {
    const p = await 平台单(10);
    expect(await 合计()).toEqual(行(10, 0, 10, 0));
    await prisma.entPlatformSettleItem.deleteMany({});
    const q = await 平台单(20), b = await 建批([q]);
    await 成(以(财务, () => 动.填开票Action(b.id, 18)));
    const 总 = (await 以(财务, () => 动.读平台总账Action()))!;
    expect(总.批次[0]).toMatchObject({ 应收: 20, 已收: null, 待结算: 20, 累计: null, 开票差: 2 });
    expect(总.没进批次.map((x) => x.projectId)).toEqual([p]);
  });
  it("一批 12 和 8，8 整单退，到账 12", async () => {
    const a = await 平台单(12), c = await 平台单(8), b = await 建批([a, c]);
    await prisma.project.update({ where: { id: c }, data: { result: "异常状态", exceptionCategoryId: "void" } });
    忘掉企业版范围();
    await 成(以(财务, () => 动.确认平台单取消Action(c, { keep: null })));
    await 到账(b.id, 12); await 结清(b.id);
    expect(await 合计()).toEqual(行(12, 12, 0, 0));
  });
  it("期初少付了 2、到账 12；多付了 2、到账 8", async () => {
    const 一 = await 建批([await 平台单(10)], { 期初: { 选: "少付了", amount: 2 } });
    await 到账(一.id, 12); await 结清(一.id);
    expect(await 合计()).toEqual(行(10, 12, 0, 0));
    const 二 = await 建批([await 平台单(10)], { platform: "编造平台乙", 期初: { 选: "多付了", amount: 2 } });
    await 到账(二.id, 8); await 结清(二.id);
    expect((await 合计())[1]).toEqual(行(10, 8, 0, 0)[0]);
    const 后 = await 平台单(1);
    expect(await 以(财务, () => 动.建批次Action({ platform: "编造平台甲", currency: "CNY", projectIds: [后], 期初: { 选: "少付了", amount: 1 } }))).toMatchObject({ ok: false, error: expect.stringContaining("第一批") });
  });
  it("老平台单没进批次留历史未核，不在平台合计里；进批那刻才改在这里算", async () => {
    const p = await 平台单(10, "CNY", "编造老单", { signDate: new Date(T0 - 10 * 天) });
    await 打开前标(p);
    expect(await 合计()).toEqual([]);
    const 收 = 应收of({ 平台单: { 订单分: 分(10), 币种: "CNY", 减去分: 0 } });
    const 两 = 拆老单({ 应收: 收.行们, 来源: 收.来源, 变更们: [], 到账们: [], 退款们: [], 已取消: false });
    expect(两.启用后.应收.reduce((s, r) => s + r.分, 0)).toBe(0);
    expect(两.历史未核.应收).toEqual([{ 币种: "CNY", 分: 分(10) }]);
    await 建批([p]);
    expect(await 合计()).toEqual(行(10, 0, 10, 0));
  });
  it("两种币分开列，不折人民币；一批只能一种币", async () => {
    await 平台单(10); const 美 = await 平台单(7, "USD");
    expect((await 合计()).map((x) => x.应收)).toEqual(expect.arrayContaining([10, 7]));
    expect(await 以(财务, () => 动.建批次Action({ platform: "编造平台甲", currency: "CNY", projectIds: [美] }))).toMatchObject({ ok: false, error: expect.stringContaining("一种币") });
  });
});

const 打开前标 = (id: string) => prisma.entProjectFinance.update({ where: { projectId: id }, data: { platformAt: new Date(T0 - 2 * 天) } });

describe("打开板块后才标的老平台单（T-1686）", () => {
  const 老单 = (额: number, 补: Record<string, unknown> = {}) => 平台单(额, "CNY", `编造老单${额}`, { signDate: new Date(T0 - 10 * 天), ...补 });
  const 没进 = async () => (await 以(财务, () => 动.读平台总账Action()))!.没进批次.map((x) => x.projectId);

  it("列得出、能建批次、能加进批次；进过批次不重复出现", async () => {
    const a = await 老单(10), c = await 老单(8);
    expect((await 没进()).sort()).toEqual([a, c].sort());
    expect(await 合计()).toEqual([]); // 进批次前仍在总览「历史未核」，这里不再算一遍
    const b = await 建批([a]);
    expect(await 没进()).toEqual([c]);
    await 成(以(财务, () => 动.加订单Action(b.id, [c])));
    expect(await 没进()).toEqual([]);
    expect((await 看到(b.id)).单数).toBe(2);
  });
  it("打开前就标的不列", async () => {
    const p = await 老单(10);
    await 打开前标(p);
    expect(await 没进()).toEqual([]);
  });
  it("打开后标、但已交付结清的照列", async () => {
    const p = await 项目("编造结清老单", { signDate: new Date(T0 - 10 * 天), phase: "订单", result: "交付结清" });
    await prisma.entProjectPayment.create({ data: { projectId: p, amount: 10, currency: "CNY", paidAt: new Date(T0 - 5 * 天), userId: 销售.id, confirmedAt: new Date(T0 - 5 * 天), confirmedById: 财务.id } });
    await 成(以(销售, () => 动.标平台单Action(p, true)));
    expect(await 没进()).toEqual([p]);
  });
  it("取消标记后消失", async () => {
    const p = await 老单(10);
    expect(await 没进()).toEqual([p]);
    await 成(以(财务, () => 动.标平台单Action(p, false)));
    expect(await 没进()).toEqual([]);
  });
});

describe("打过码的平台名原样交回（T-1200）", () => {
  it("换回原号存库；认不出的整笔不建", async () => {
    await 建批([await 平台单(10)], { platform: "13700001111" });
    const r = await 建批([await 平台单(10)], { platform: "137****1111" });
    expect((await prisma.entPlatformSettle.findUniqueOrThrow({ where: { id: r.id! } })).platform).toBe("13700001111");
    const 单 = await 平台单(10);
    const 拒 = await 以(财务, () => 动.建批次Action({ platform: "139****9999", currency: "CNY", projectIds: [单] }));
    expect(拒.ok).toBe(false);
    expect(await prisma.entPlatformSettle.count({ where: { platform: { contains: "****" } } })).toBe(0);
  });
});

describe("到账和作废", () => {
  it("币种要同批次、流水号查重、有确认到账不许作废、撤到账后能作废", async () => {
    const p = await 平台单(20), b = await 建批([p]);
    expect(await 以(财务, async () => 动.登记到账Action(b.id, { amount: 1, currency: "USD", paidAt: 今, 看到笔数: await 笔数(b.id) }))).toMatchObject({ ok: false, error: expect.stringContaining("币种") });
    const r = await 到账(b.id, 5, "HD-1");
    expect(await 以(财务, async () => 动.登记到账Action(b.id, { amount: 1, currency: "CNY", paidAt: 今, receiptNo: "HD-1", 看到笔数: await 笔数(b.id) }))).toMatchObject({ ok: false, error: expect.stringContaining("流水号") });
    expect(await 以(财务, () => 动.作废批次Action(b.id, "编造原因"))).toMatchObject({ ok: false, error: expect.stringContaining("先撤到账") });
    await 成(以(财务, () => 动.作废到账Action(r, "编造原因")));
    const 待 = (await 成(以(财务, async () => 动.登记到账Action(b.id, { amount: 3, currency: "CNY", paidAt: 今, 看到笔数: await 笔数(b.id) })))) as { ok: true; id: string };
    await 成(以(财务, () => 动.作废批次Action(b.id, "编造原因")));
    expect(await 以(财务, () => 动.确认到账Action(待.id))).toEqual({ ok: false, error: 批次作废不能确认话 });
    expect(await 以(财务, () => 动.加订单Action(b.id, [p]))).toMatchObject({ ok: false, error: expect.stringContaining("不能再加单") });
    expect(await 以(财务, () => 动.结清批次Action(b.id, { 单数: 1, 应收: 20, 已收: null }))).toMatchObject({ ok: false });
    expect(await 以(财务, () => 动.填开票Action(b.id, 1))).toMatchObject({ ok: false });
    // 作废批次里的单当没进批次，能重新挂
    await 建批([p]);
  });
  it("结清记到单上；进了批次不能改金额、不能取消标记、不能彻底删", async () => {
    const p = await 平台单(20), b = await 建批([p]);
    expect(await 以(财务, () => 动.结清批次Action(b.id, { 单数: 1, 应收: 20, 已收: null }))).toMatchObject({ ok: false, error: expect.stringContaining("到账") });
    await 到账(b.id, 20); await 结清(b.id);
    expect((await prisma.entProjectFinance.findUnique({ where: { projectId: p } }))!.actualSettledAt).not.toBeNull();
    expect(await 以(销售, () => 动.填订单金额Action(p, { amount: 1, currency: "CNY" }))).toMatchObject({ ok: false });
    expect(await 以(财务, () => 动.标平台单Action(p, false))).toMatchObject({ ok: false });
    expect(await 不能彻底删话(prisma as never, "项目", [p])).toBe(进了批次话);
  });
});

describe("谁能做什么、看到什么", () => {
  it("逐角色：标单和金额只有能管这一单的人，批次只有财务（系统管理员看全）", async () => {
    const id = await 项目();
    for (const u of [别人, 只读, 生产, 发运]) expect(await 以(u, () => 动.标平台单Action(id, true)), u.name).toMatchObject({ ok: false });
    await 成(以(销售, () => 动.标平台单Action(id, true)));
    expect(await 以(销售, () => 动.标平台单Action(id, false))).toMatchObject({ ok: false });
    for (const u of [别人, 只读, 生产, 发运]) expect(await 以(u, () => 动.填订单金额Action(id, { amount: 9, currency: "CNY" })), u.name).toMatchObject({ ok: false });
    await 成(以(销售, () => 动.填订单金额Action(id, { amount: 9, currency: "CNY" })));
    for (const u of [销售, 别人, 主管, 只读, 生产, 发运]) expect(await 以(u, () => 动.建批次Action({ platform: "编造平台甲", currency: "CNY", projectIds: [id] })), u.name).toMatchObject({ ok: false });
    const b = await 建批([id]);
    for (const u of [销售, 别人, 主管, 只读, 生产, 发运]) {
      expect(await 以(u, async () => 动.登记到账Action(b.id, { amount: 1, currency: "CNY", paidAt: 今, 看到笔数: await 笔数(b.id) })), u.name).toMatchObject({ ok: false });
      expect(await 以(u, () => 动.读平台总账Action()), u.name).toBeNull();
    }
    expect(await 以(管, () => 动.读平台总账Action())).not.toBeNull();
    expect(await 以(财务, () => 动.读平台总账Action())).not.toBeNull();
  });
  it("主管不能替下属标、填、取消标记；能看合同金额的能看单笔；系统管理员能标能取消", async () => {
    const id = await 项目();
    expect(await 以(主管, () => 动.标平台单Action(id, true))).toMatchObject({ ok: false });
    await 成(以(管, () => 动.标平台单Action(id, true)));
    expect(await 以(主管, () => 动.填订单金额Action(id, { amount: 9, currency: "CNY" }))).toMatchObject({ ok: false });
    await 成(以(销售, () => 动.填订单金额Action(id, { amount: 9, currency: "CNY" })));
    expect(await 以(主管, () => 动.标平台单Action(id, false))).toMatchObject({ ok: false });
    expect(await 以(主管, () => 动.读平台单Action(id))).toMatchObject({ 金额: { amount: 9 }, 能标: false, 能填: false, 能取消: false });
    await 成(以(管, () => 动.标平台单Action(id, false)));
  });
  it("负责人只看自己这单的金额和结清没有，不带批次和到账", async () => {
    const p = await 平台单(20), b = await 建批([p]);
    await 到账(b.id, 20);
    expect(await 以(销售, () => 动.读平台单Action(p))).toEqual({ 平台单: true, 金额: { amount: 20, currency: "CNY" }, 批: { 结清: false }, 能标: false, 能填: false, 能取消: false });
    expect((await 以(财务, () => 动.读平台单Action(p)))!.批).toEqual({ 结清: false, 批次id: b.id });
    expect((await 以(管, () => 动.读平台单Action(p)))!.批).toMatchObject({ 批次id: b.id });
    for (const u of [别人, 生产, 发运]) expect(await 以(u, () => 动.读平台单Action(p)), u.name).toBeNull();
  });
  it("取消要先转异常状态，只有财务能确认；留下的照留下的算", async () => {
    const p = await 平台单(20), b = await 建批([p]);
    expect(await 以(财务, () => 动.确认平台单取消Action(p, { keep: 3, currency: "CNY" }))).toMatchObject({ ok: false });
    await prisma.project.update({ where: { id: p }, data: { result: "异常状态", exceptionCategoryId: "dispute-cancel" } });
    忘掉企业版范围();
    expect(await 以(销售, () => 动.确认平台单取消Action(p, { keep: 3, currency: "CNY" }))).toMatchObject({ ok: false });
    await 成(以(财务, () => 动.确认平台单取消Action(p, { keep: 3, currency: "CNY" })));
    expect((await 合计())[0].应收).toBe(3);
    expect(b.id).toBeTruthy();
  });
});

describe("别处跟着", () => {
  // 口径：平台单没合同、没定金（操作说明「平台单」）；填了订单金额的连合同金额也不要
  it("平台单免合同附件、合同金额、合同已生效、定金；别的单照要；没填订单金额不免", async () => {
    const p = await 平台单(10), q = await 项目("编造普通单");
    const 是 = (await 读财务必填(prisma, p)).财务, 否 = (await 读财务必填(prisma, q)).财务;
    for (const 项 of ["合同附件", "合同金额", "合同已生效", "定金金额"]) {
      expect(财务免了(项, "签订合同", 是), 项).toBe(true);
      expect(财务免了(项, "签订合同", 否), 项).toBe(false);
    }
    const 空 = { ...是!, 财务: { ...是!.财务!, orderAmount: null } };
    expect(财务免了("合同金额", "签订合同", 空)).toBe(false);
    expect(平台单提示(["合同金额"], 空)).toBe("平台单请先填平台订单金额");
  });
  it("没凭证时只有平台单能选「平台结算，已查账」", async () => {
    const p = await 平台单(10);
    const r = (await 以(销售, () => 记回款(p, { paidAt: 今, currency: "CNY", amount: 1 }))) as { ok: boolean };
    expect(r.ok).toBe(true);
    const 款 = await prisma.entProjectPayment.findFirstOrThrow({ where: { projectId: p } });
    expect(await 以(财务, () => 确认回款(财务, 款.id, new Date(T0), "platform"))).toMatchObject({ ok: true });
    const q = await 项目("编造普通单");
    await 以(销售, () => 记回款(q, { paidAt: 今, currency: "CNY", amount: 2 }));
    const 普 = await prisma.entProjectPayment.findFirstOrThrow({ where: { projectId: q } });
    expect(await 以(财务, () => 确认回款(财务, 普.id, new Date(T0), "platform"))).toMatchObject({ ok: false });
    const { 凭证卡数据of } = await import("@/packs/finance/lib/proof-card-db");
    const { 读组织 } = await import("@/lib/enterprise/org");
    const 行 = await prisma.project.findUniqueOrThrow({ where: { id: p } });
    expect((await 以(财务, async () => 凭证卡数据of(财务, await 读组织(), 行)))!.回款.平台单).toBe(true);
  });
  it("对账导回：平台单的已开票金额不收，别的单照判", async () => {
    const p = await 平台单(10, "CNY", "编造订单甲", { phase: "订单", node: "签订合同" });
    const 导 = await 以(管, () => 导出核对表(管, new Date(T0)));
    if (!导.ok) throw new Error(导.error);
    const 表 = 读核对表(填表(写xlsx(导.表们), { 主表: { [p]: { 已开票金额: 5, 居间费: 1 } } }));
    if (!表.ok) throw new Error(表.error);
    const r = await 以(财务, () => 比对核对表(财务, 表, new Date(T0)));
    if (!r.ok) throw new Error(r.error);
    expect(r.格们.find((g) => g.字段 === "已开票金额")).toMatchObject({ 结果: "不写", 因: 平台单开票不写话 });
    expect(r.格们.find((g) => g.字段 === "居间费")!.因).not.toBe(平台单开票不写话);
  });
  it("AI 和对账分表：平台单不答没开票；开关关着原样", async () => {
    const p = await 平台单(10), q = await 项目("编造普通单"), b = await 建批([p]);
    await 到账(b.id, 4);
    const rows: Record<string, unknown>[] = [{ id: p, invoiced: false, invoicedAmount: null }, { id: q, invoiced: false, invoicedAmount: null }];
    await 换平台开票字(rows);
    expect(rows).toEqual([{ id: p, invoiced: "见平台批次", invoicedAmount: "见平台批次" }, { id: q, invoiced: false, invoicedAmount: null }]);
    const 表 = await 批次分表([p]);
    expect(表).toHaveLength(2);
    expect(表[0]).toMatchObject({ 应收: 10, 已收: 4, 待结算: 6 });
    await 开(false);
    const 原: Record<string, unknown>[] = [{ id: p, invoiced: false }];
    await 换平台开票字(原);
    expect(原).toEqual([{ id: p, invoiced: false }]);
  });
  it("开关关着：动作都拒、读都回空、一行不写", async () => {
    const id = await 项目();
    await 开(false);
    expect(await 以(销售, () => 动.标平台单Action(id, true))).toMatchObject({ ok: false });
    expect(await 以(财务, () => 动.建批次Action({ platform: "编造平台甲", currency: "CNY", projectIds: [id] }))).toMatchObject({ ok: false });
    expect(await 以(财务, () => 动.读平台总账Action())).toBeNull();
    expect(await 以(销售, () => 动.读平台单Action(id))).toBeNull();
    expect(await prisma.entProjectFinance.count()).toBe(0);
  });
});

/** 先读的 读完、要开写事务时停住，让 插进来的 整笔做完再放行：两笔都是真跑，只定先后 */
const 插队 = async <A, B>(先读的: () => Promise<A>, 插进来的: () => Promise<B>): Promise<[A, B]> => {
  let 到了!: () => void, 放行!: () => void;
  const 停住 = new Promise<void>((r) => { 到了 = r; }), 门 = new Promise<void>((r) => { 放行 = r; });
  闸.前 = async () => { 到了(); await 门; };
  const 甲笔 = 先读的();
  await 停住;
  const 乙 = await 插进来的();
  放行();
  return [await 甲笔, 乙];
};

const 批行 = (id: string) => prisma.entPlatformSettle.findUniqueOrThrow({ where: { id } });
const 单行 = (projectId: string) => prisma.entProjectFinance.findUniqueOrThrow({ where: { projectId } });
const 转异常 = async (id: string) => { await prisma.project.update({ where: { id }, data: { result: "异常状态", exceptionCategoryId: "dispute-cancel" } }); 忘掉企业版范围(); };
const 记一笔 = async (id: string, amount = 1) => { await 成(以(销售, () => 记回款(id, { paidAt: 今, currency: "CNY", amount }))); return prisma.entProjectPayment.findFirstOrThrow({ where: { projectId: id } }); };
const 话带 = (s: string) => ({ ok: false, error: expect.stringContaining(s) });

describe("审查一轮", () => {
  it("已结清批次作废到账：退回待核、清结清标记、差额回到待结算", async () => {
    const p = await 平台单(20), b = await 建批([p]);
    const r = await 到账(b.id, 18); await 结清(b.id);
    await 成(以(财务, () => 动.作废到账Action(r, "编造原因")));
    expect(await 批行(b.id)).toMatchObject({ status: "待核", settledById: null, settledAt: null });
    expect(await 单行(p)).toMatchObject({ actualSettledById: null, actualSettledAt: null });
    expect(await 合计()).toEqual(行(20, 0, 20, 0));
  });
  it("已结清的批次不许再登记、确认到账", async () => {
    const b = await 建批([await 平台单(20)]);
    await 到账(b.id, 18); await 结清(b.id);
    expect(await 以(财务, async () => 动.登记到账Action(b.id, { amount: 2, currency: "CNY", paidAt: 今, 看到笔数: await 笔数(b.id) }))).toMatchObject(话带("请登记到下一批"));
    const 漏 = await prisma.entPlatformReceipt.create({ data: { settleId: b.id, amount: 2, currency: "CNY", paidAt: new Date(T0), createdById: 财务.id } });
    expect(await 以(财务, () => 动.确认到账Action(漏.id))).toMatchObject(话带("请登记到下一批"));
  });
  it("财务核完取消的单，负责人改不了订单金额和币种", async () => {
    const p = await 平台单(10);
    await 转异常(p);
    await 成(以(财务, () => 动.确认平台单取消Action(p, { keep: 3, currency: "CNY" })));
    expect(await 以(销售, () => 动.填订单金额Action(p, { amount: 10, currency: "USD" }))).toMatchObject(话带("取消"));
    expect(await 以(销售, () => 动.填订单金额Action(p, { amount: 2, currency: "CNY" }))).toMatchObject(话带("取消"));
    expect(await 单行(p)).toMatchObject({ orderAmount: 10, orderCurrency: "CNY", cancelKeepAmount: 3 });
  });
  it("结清中间加进一单：不结清，回刷新再看", async () => {
    const a = await 平台单(20), c = await 平台单(10), b = await 建批([a]);
    await 到账(b.id, 20);
    const 数 = await 看到(b.id);
    const [结, 加] = await 插队(() => 以(财务, () => 动.结清批次Action(b.id, 数)), () => 以(财务, () => 动.加订单Action(b.id, [c])));
    expect(加).toEqual({ ok: true });
    expect(结).toEqual({ ok: false, error: "内容刚改过，刷新再看" });
    expect((await 批行(b.id)).status).toBe("待核");
    expect((await 单行(a)).actualSettledAt).toBeNull();
    await 结清(b.id);
    expect((await 单行(c)).actualSettledAt).not.toBeNull();
  });
  it("进了公海的单，原负责人不能标、不能填金额和退货", async () => {
    const p = await 平台单(20), q = await 项目("编造未标单"), b = await 建批([p]);
    const r = await 平台单(5);
    await prisma.project.updateMany({ where: { id: { in: [p, q, r] } }, data: { pooledAt: new Date(T0) } });
    忘掉企业版范围();
    expect(await 以(销售, () => 动.标平台单Action(q, true))).toMatchObject({ ok: false });
    expect(await 以(销售, () => 动.填订单金额Action(r, { amount: 1, currency: "CNY" }))).toMatchObject({ ok: false });
    expect(await 以(销售, () => 动.填退货Action(b.id, p, 1))).toMatchObject({ ok: false });
    expect((await 单行(r)).orderAmount).toBe(5);
    await 成(以(管, () => 动.填订单金额Action(r, { amount: 6, currency: "CNY", 看到金额: 5, 看到币种: "CNY" })));
    // 系统管理员兼着财务：预计成交金额也跟着改得动（2026-12-25 一度被财务写段拦下）
    expect((await prisma.project.findUniqueOrThrow({ where: { id: r }, select: { amount: true } })).amount).toBe(6);
  });
  it("没填订单金额不免合同附件、合同已生效、定金，提示先填", async () => {
    const id = await 项目();
    await 成(以(销售, () => 动.标平台单Action(id, true)));
    const 空 = (await 读财务必填(prisma, id)).财务;
    for (const 项 of ["合同附件", "合同已生效", "定金金额"]) expect(财务免了(项, "签订合同", 空), 项).toBe(false);
    expect(平台单提示(["合同附件"], 空)).toContain("先填平台订单金额");
    expect(平台单提示(["验收报告"], 空)).toBeNull();
  });
  it("开关关着：批次分表一行不给", async () => {
    const p = await 平台单(10); await 建批([p]);
    await 开(false);
    expect(await 批次分表([p])).toEqual([]);
  });
  it("确认退货、确认优惠带页面上看到的数，不同就拒", async () => {
    const p = await 平台单(20), b = await 建批([p]);
    await 成(以(销售, () => 动.填退货Action(b.id, p, 3)));
    await 成(以(销售, () => 动.填退货Action(b.id, p, 8)));
    expect(await 以(财务, () => 动.确认退货Action(b.id, p, 3))).toEqual({ ok: false, error: "内容刚改过，刷新再看" });
    await 成(以(财务, () => 动.填优惠Action(b.id, { amount: 2 })));
    expect(await 以(财务, () => 动.确认优惠Action(b.id, 1))).toEqual({ ok: false, error: "内容刚改过，刷新再看" });
    expect((await 合计())[0].应收).toBe(20);
  });
  it("第一批期初填错作废后，已有第二批也能在新建的批里补填；有批填过就不能再填", async () => {
    const 一 = await 建批([await 平台单(10)], { 期初: { 选: "少付了", amount: 2 } });
    await 建批([await 平台单(10)]);
    await 成(以(财务, () => 动.作废批次Action(一.id, "编造原因")));
    await 建批([await 平台单(10)], { 期初: { 选: "少付了", amount: 3 } });
    const 后 = await 平台单(1);
    expect(await 以(财务, () => 动.建批次Action({ platform: "编造平台甲", currency: "CNY", projectIds: [后], 期初: { 选: "少付了", amount: 1 } }))).toMatchObject(话带("期初"));
  });
  it("有确认回款的单不许标平台单，没确认的也要先处理；启用前的老单照旧能标", async () => {
    const id = await 项目(), 款 = await 记一笔(id);
    expect(await 以(销售, () => 动.标平台单Action(id, true))).toMatchObject(话带("没确认的回款"));
    await prisma.entProjectPayment.update({ where: { id: 款.id }, data: { confirmedById: 财务.id, confirmedAt: new Date(T0) } });
    expect(await 以(销售, () => 动.标平台单Action(id, true))).toEqual({ ok: false, error: "这单已有确认到账，先请系统管理员撤销确认再标" });
    const 老 = await 项目("编造老单", { signDate: new Date(T0 - 10 * 天) });
    await 记一笔(老, 2); // 同客户同金额会先问一句（T-1390）
    await 成(以(销售, () => 动.标平台单Action(老, true)));
  });
  it("财务能改留下金额并留日志；进了有确认到账的批次不能改；别人不能改", async () => {
    const p = await 平台单(20), b = await 建批([p]);
    expect(await 以(财务, () => 动.改平台单留下金额Action(p, { keep: 1 }))).toMatchObject({ ok: false });
    await 转异常(p);
    await 成(以(财务, () => 动.确认平台单取消Action(p, { keep: 3, currency: "CNY" })));
    expect(await 以(销售, () => 动.改平台单留下金额Action(p, { keep: 5 }))).toMatchObject({ ok: false });
    expect(await 以(财务, () => 动.改平台单留下金额Action(p, { keep: 21 }))).toMatchObject(话带("订单金额"));
    await 成(以(财务, () => 动.改平台单留下金额Action(p, { keep: 5, 看到留下: 3 })));
    expect(await 单行(p)).toMatchObject({ cancelStatus: "已核", cancelKeepAmount: 5, cancelKeepCurrency: "CNY" });
    expect(await prisma.auditLog.count({ where: { action: "platform-cancel-keep", entityId: p } })).toBe(1);
    await 到账(b.id, 5);
    expect(await 以(财务, () => 动.改平台单留下金额Action(p, { keep: null, 清掉: true, 看到留下: 5 }))).toMatchObject(话带("到账"));
  });
  it("已开票金额是 0 的平台单：导出和 AI 都写见平台批次", async () => {
    const p = await 平台单(10, "CNY", "编造订单甲", { phase: "订单", node: "签订合同", invoicedAmount: 0 });
    const 导 = await 以(管, () => 导出核对表(管, new Date(T0)));
    if (!导.ok) throw new Error(导.error);
    const 主 = 导.表们.find((t) => t.名 === "主表")!;
    expect(主.行[0][主.表头.indexOf("已开票金额")]).toBe("见平台批次");
    const rows: Record<string, unknown>[] = [{ id: p, invoicedAmount: 0 }];
    await 换平台开票字(rows);
    expect(rows[0].invoicedAmount).toBe("见平台批次");
  });
  it("到账日不收不存在的日子和将来的日子", async () => {
    const b = await 建批([await 平台单(20)]);
    for (const paidAt of [`${今.slice(0, 4)}-02-31`, 北京日(new Date(T0 + 天))]) {
      expect(await 以(财务, async () => 动.登记到账Action(b.id, { amount: 1, currency: "CNY", paidAt, 看到笔数: await 笔数(b.id) })), paidAt).toMatchObject(话带("到账那天"));
    }
  });
});

describe("返修3：留下金额清成没有要明说；改金额带打开框时的旧值", () => {
  const 改过了 = { ok: false, error: "内容刚改过，刷新再看" };
  const 取消 = async () => { const p = await 平台单(20); await 转异常(p); return p; };
  const 留 = async (p: string) => (await prisma.entProjectFinance.findUnique({ where: { projectId: p } }))!;
  it("确认取消填 0 要带清掉，空着照旧算没约定；改留下空着和 0 不带清掉都不动", async () => {
    const p = await 取消(), q = await 取消();
    expect(await 以(财务, () => 动.确认平台单取消Action(p, { keep: 0, currency: "CNY" }))).toMatchObject(话带("清掉"));
    expect((await 留(p)).cancelStatus).not.toBe("已核");
    await 成(以(财务, () => 动.确认平台单取消Action(p, { keep: 0, currency: "CNY", 清掉: true })));
    await 成(以(财务, () => 动.确认平台单取消Action(q, { keep: 3, currency: "CNY" })));
    for (const keep of [null, 0]) expect(await 以(财务, () => 动.改平台单留下金额Action(q, { keep, 看到留下: 3 }))).toMatchObject(话带("清掉"));
    expect((await 留(q)).cancelKeepAmount).toBe(3);
    await 成(以(财务, () => 动.改平台单留下金额Action(q, { keep: 0, 清掉: true, 看到留下: 3 })));
    expect((await 留(q)).cancelKeepAmount).toBe(0);
    expect((await 留(p)).cancelKeepAmount).toBe(0);
  });
  it("改留下：旧页面带的数对不上就不写", async () => {
    const p = await 取消();
    await 成(以(财务, () => 动.确认平台单取消Action(p, { keep: 3, currency: "CNY" })));
    for (const x of [{ keep: 5 }, { keep: 5, 看到留下: 4 }, { keep: null, 清掉: true, 看到留下: null }]) expect(await 以(财务, () => 动.改平台单留下金额Action(p, x))).toEqual(改过了);
    expect((await 留(p)).cancelKeepAmount).toBe(3);
  });
  it("记开票金额：没带旧数、旧数过期都不写", async () => {
    const b = await 建批([await 平台单(20)]);
    await 成(以(财务, () => 动.填开票Action(b.id, 18, null)));
    for (const 看到 of [undefined, null, 17]) expect(await 以(财务, () => 动.填开票Action(b.id, 20, 看到))).toEqual(改过了);
    expect((await prisma.entPlatformSettle.findUnique({ where: { id: b.id } }))!.invoicedAmount).toBe(18);
    await 成(以(财务, () => 动.填开票Action(b.id, null, 18)));
  });
  it("改订单金额：数或币种和打开框时不一样就不写", async () => {
    const p = await 平台单(20);
    const 旧 = [{}, { 看到金额: 19, 看到币种: "CNY" }, { 看到金额: 20, 看到币种: "USD" }];
    for (const x of 旧) expect(await 以(销售, () => 动.填订单金额Action(p, { amount: 30, currency: "CNY", ...x }))).toEqual(改过了);
    expect((await 留(p)).orderAmount).toBe(20);
    await 成(以(销售, () => 动.填订单金额Action(p, { amount: 30, currency: "CNY", 看到金额: 20, 看到币种: "CNY" })));
  });
});
