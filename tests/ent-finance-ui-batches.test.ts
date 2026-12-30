/**
 * 财务页「平台批次」页签（T-1056 界面-07）按页面的调法走一遍：读 → 建批 → 到账 → 确认 → 结清；看到的数不符拒；销售读到 null、开关关着照旧。
 * 测试数据都是编的；时间用注入的固定毫秒数。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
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
/** 页面结清框里摆着的那几个数 */
const 看到 = async (批: string) => { const b = (await 读())!.批次.find((x) => x.id === 批)!; return { 单数: b.订单.length, 应收: b.应收, 已收: b.已收 }; };
const 结清 = async (批: string, 数?: Awaited<ReturnType<typeof 看到>>) => { const x = 数 ?? (await 看到(批)); return 以(财务, () => 动.结清批次Action(批, x)); };
const 取消单 = async (id: string, keep: number | null) => {
  await prisma.project.update({ where: { id }, data: { result: "异常状态", exceptionCategoryId: "dispute-cancel" } });
  忘掉企业版范围();
  await 成(以(财务, () => 动.确认平台单取消Action(id, { keep, currency: "CNY" })));
};
const 到账 = async (批: string, 额: number, 流水?: string) => {
  const r = (await 成(以(财务, async () => 动.登记到账Action(批, { amount: 额, currency: "CNY", paidAt: 今, receiptNo: 流水, 看到笔数: await 笔数(批) })))) as { ok: true; id: string };
  await 成(以(财务, () => 动.确认到账Action(r.id)));
  return r.id;
};

const 读 = async (u: 人 = 财务) => 以(u, () => 动.读平台总账Action());

describe("平台批次页走一遍", () => {
  it("没进批次勾两单建批 → 登记到账 → 确认 → 结清，页面要的数每步都读得到", async () => {
    const 甲 = await 平台单(20), 乙 = await 平台单(10);
    expect((await 读())!.没进批次.map((o) => o.projectId).sort()).toEqual([甲, 乙].sort());
    const b = await 建批([甲, 乙], { 期初: null });
    let 账 = (await 读())!;
    expect(账.没进批次).toEqual([]);
    // 登记到账框默认带的就是这个数
    expect(账.批次[0]).toMatchObject({ id: b.id, status: "待核", 待结算: 30, 已收: null });
    const r = (await 成(以(财务, () => 动.登记到账Action(b.id, { amount: 30, currency: "CNY", paidAt: 今, receiptNo: "", note: "", 看到笔数: 0 })))) as { ok: true; id: string };
    expect((await 读())!.批次[0]).toMatchObject({ 待确认: 30, 到账: [{ id: r.id, 已确认: false, paidAt: 今 }] });
    await 成(以(财务, () => 动.确认到账Action(r.id)));
    await 成(结清(b.id));
    账 = (await 读())!;
    expect(账.批次[0]).toMatchObject({ status: "已结清", 已收: 30, 待结算: 0, 差额: 0 });
  });

  it("页面上看到的数和库里不一样：优惠、退货都不确认", async () => {
    const p = await 平台单(20), b = await 建批([p]);
    await 成(以(财务, () => 动.填优惠Action(b.id, { amount: 2 })));
    expect(await 以(财务, () => 动.确认优惠Action(b.id, 1))).toMatchObject({ ok: false, error: expect.stringContaining("刷新") });
    await 成(以(销售, () => 动.填退货Action(b.id, p, 5)));
    expect(await 以(财务, () => 动.确认退货Action(b.id, p, 4))).toMatchObject({ ok: false, error: expect.stringContaining("刷新") });
    expect((await 读())!.批次[0]).toMatchObject({ 优惠已确认: false, 订单: [{ 退货: 5, 退货已确认: false }] });
  });

  it("系统管理员读得到；销售读到 null；直接调建批被拒", async () => {
    const p = await 平台单(20);
    expect(await 读(管)).not.toBeNull();
    expect(await 读(销售)).toBeNull();
    expect(await 以(销售, () => 动.建批次Action({ platform: "编造平台甲", currency: "CNY", projectIds: [p] }))).toMatchObject({ ok: false });
  });

  it("关着照旧：读到 null，页面什么都不画", async () => {
    await 开(false);
    expect(await 读()).toBeNull();
  });
});

describe("动钱的几步认页面上看到的数（界面-07 返修）", () => {
  it("结清：看到以后批里加了单、确认了优惠，都不结；刷新后按新数能结", async () => {
    const 甲 = await 平台单(30), 乙 = await 平台单(20), b = await 建批([甲]);
    await 到账(b.id, 30);
    const 旧 = await 看到(b.id);
    await 成(以(财务, () => 动.加订单Action(b.id, [乙])));
    expect(await 结清(b.id, 旧)).toMatchObject({ ok: false, error: expect.stringContaining("刷新") });
    const 中 = await 看到(b.id);
    await 成(以(财务, () => 动.填优惠Action(b.id, { amount: 2 })));
    await 成(以(财务, () => 动.确认优惠Action(b.id, 2)));
    expect(await 结清(b.id, 中)).toMatchObject({ ok: false, error: expect.stringContaining("刷新") });
    expect((await 读())!.批次[0]).toMatchObject({ status: "待核" });
    await 成(结清(b.id));
  });

  it("结清：应收、已收没变但单子数变了，也不结", async () => {
    const 甲 = await 平台单(30), 乙 = await 平台单(20), b = await 建批([甲]);
    await 到账(b.id, 30);
    const 旧 = await 看到(b.id);
    await 成(以(财务, () => 动.加订单Action(b.id, [乙])));
    expect(await 结清(b.id, { ...旧, 应收: 50 })).toMatchObject({ ok: false, error: expect.stringContaining("刷新") });
  });

  it("到账：默认数扣掉待确认的；照着同一个笔数登第二次被拒", async () => {
    const p = await 平台单(30), b = await 建批([p]);
    const 登 = (看到笔数: number) => 以(财务, () => 动.登记到账Action(b.id, { amount: 30, currency: "CNY", paidAt: 今, 看到笔数 }));
    expect((await 读())!.批次[0]).toMatchObject({ 还没登记的: 30 });
    await 成(登(0));
    expect((await 读())!.批次[0]).toMatchObject({ 待确认: 30, 还没登记的: 0 });
    expect(await 登(0)).toMatchObject({ ok: false, error: expect.stringContaining("到账") });
    expect((await 读())!.批次[0]).toMatchObject({ 待确认: 30 });
  });

  it("读法带取消标志：批里的单给已取消、留下、能改留下；有确认到账就不能改、不能作废", async () => {
    const 甲 = await 平台单(20), 乙 = await 平台单(10), b = await 建批([甲, 乙]);
    await 取消单(甲, 5);
    const 行 = async () => (await 读())!.批次[0];
    expect((await 行()).订单).toMatchObject([{ projectId: 甲, 已取消: true, 留下: 5, 能改留下: true }, { projectId: 乙, 已取消: false, 留下: null, 能改留下: false }]);
    expect(await 行()).toMatchObject({ 能作废: true });
    await 到账(b.id, 15);
    expect((await 行()).订单[0]).toMatchObject({ 已取消: true, 能改留下: false });
    expect(await 行()).toMatchObject({ 能作废: false });
  });

  it("没进批次：整单取消又没留下的不列，有留下的带两格", async () => {
    const 甲 = await 平台单(20), 乙 = await 平台单(10), 丙 = await 平台单(8);
    await 取消单(甲, null);
    await 取消单(乙, 4);
    const 列 = (await 读())!.没进批次;
    expect(列.map((o) => o.projectId).sort()).toEqual([乙, 丙].sort());
    expect(列.find((o) => o.projectId === 乙)).toMatchObject({ 已取消: true, 留下: 4 });
    expect(列.find((o) => o.projectId === 丙)).toMatchObject({ 已取消: false, 留下: null });
  });

  it("优惠备注读得回来", async () => {
    const p = await 平台单(20), b = await 建批([p]);
    await 成(以(财务, () => 动.填优惠Action(b.id, { amount: 2, note: "编造备注" })));
    expect((await 读())!.批次[0]).toMatchObject({ 优惠备注: "编造备注" });
  });

  it("优惠：没传的格不动；带的旧值和库里不一样就拒，不盖掉别人的", async () => {
    const p = await 平台单(20), b = await 建批([p]);
    const 现 = async () => { const x = (await 读())!.批次[0]; return [x.优惠, x.优惠备注]; };
    await 成(以(财务, () => 动.填优惠Action(b.id, { amount: 2, note: "旧备注" })));
    // 另一个人改了备注
    await 成(以(财务, () => 动.填优惠Action(b.id, { note: "新备注", 看到备注: "旧备注" })));
    // 停在旧页面的人只改金额
    await 成(以(财务, () => 动.填优惠Action(b.id, { amount: 3, 看到优惠: 2 })));
    expect(await 现()).toEqual([3, "新备注"]);
    const 拒 = { ok: false, error: "内容刚改过，刷新再看" };
    expect(await 以(财务, () => 动.填优惠Action(b.id, { note: "盖掉", 看到备注: "旧备注" }))).toEqual(拒);
    expect(await 以(财务, () => 动.填优惠Action(b.id, { amount: 4, 看到优惠: 2 }))).toEqual(拒);
    // 一格对不上，两格都不写
    expect(await 以(财务, () => 动.填优惠Action(b.id, { amount: 4, 看到优惠: 3, note: "盖掉", 看到备注: "旧备注" }))).toEqual(拒);
    expect(await 现()).toEqual([3, "新备注"]);
    await 成(以(财务, () => 动.填优惠Action(b.id, { note: "", 看到备注: "新备注" })));
    expect(await 现()).toEqual([3, null]);
  });
});
