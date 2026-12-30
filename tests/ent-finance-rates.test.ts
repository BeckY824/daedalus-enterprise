/**
 * T-0697 财务配每人提成比例（Even E-1486 第 4 点选 B、E-1487 照办）：
 * 两位财务（开票列表财务，业务角色是只读管理员）能看能改每人全部比例（底价 / 溢价 / 结算金额比例 / 结算口径）；只放比例这一项，
 * 业务线三套、提成金额、分配、更正对财务照旧关着（提成卡按 E-1513 财务可看）。配比例触发补固定（T-0689）时，查询和固定包进 看全部 + 结算写，补到的项目范围和总管理配时相同。
 * 在途：已固定的不动；两人同时配以后写的比例为准（写事务串行，沿 T-0689）。测试数据都是编的；不写死日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFile } from "node:fs/promises";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键, 权限组织 } from "@/lib/enterprise/org";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 比例写 } from "@/lib/team-scope";
import { 改按人提成比例, 改提成比例, 存提成分配, 更正实际提成 as 更正动作 } from "@/packs/finance/ui/projects/commission-actions";
import { 能配每人提成比例, 能改提成比例, 能改提成, 能更正提成, 能看提成, 读项目提成 } from "@/packs/finance/lib/commission-db";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 财务: 人, 线财务: 人, 销售: 人, 销管: 人, 条线: 人, 只读: 人, 教练: 人, 乙: 人, 丙: 人, 他客户: string;
const 键 = "entCommissionRatesByUser";
const 补固定动作 = "commission-autofix";
const 造人 = async (key: string, name: string, role: string, bizRole: string | null, line: string | null = null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  if (bizRole) await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 配 = (u: 人, 对象: 人, 比例: number | null) => 以(u, () => 改按人提成比例({ [对象.id]: { 底价比例: null, 溢价比例: null, 口径: "结算金额", 结算金额比例: 比例 } }));
const 建订单 = async (负责人: 人, name: string, 客户id: string, 额外: Record<string, unknown> = {}) =>
  (await prisma.project.create({
    data: {
      name, customerId: 客户id, ownerId: 负责人.id, creatorId: 负责人.id, phase: "订单", node: "生产备货", amount: 0,
      settleAmount: 200000, settleCurrency: "CNY", settleStatus: "已确认", settleConfirmedAt: new Date(0), ...额外,
    },
  })).id;
const 行 = (id: string) => prisma.entCommission.findUnique({ where: { projectId: id } });
const 读按人 = async () => JSON.parse((await prisma.setting.findUniqueOrThrow({ where: { key: 键 } })).value) as Record<string, Record<string, unknown>>;
const 补日志 = () => prisma.auditLog.findMany({ where: { action: 补固定动作 }, orderBy: { id: "asc" } });

const 原开票财务 = [...开票列表财务];
afterEach(() => { 开票列表财务.clear(); for (const id of 原开票财务) 开票列表财务.add(id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  线财务 = await 造人("fin2", "测试财务乙", "SALES", "admin", "外贸"); // 财务带了业务线：读范围只有外贸，补固定要靠 看全部 才补得到内贸负责人的项目
  销售 = await 造人("s1", "测试销售", "SALES", "sales");
  销管 = await 造人("sm", "测试销管", "MANAGER", "sales_mgr");
  条线 = await 造人("ld", "测试条线总管理", "MANAGER", "director", "内贸");
  只读 = await 造人("ro", "测试只读管理员", "SALES", "admin");
  教练 = await 造人("co", "测试教练", "SALES", "coach");
  乙 = await 造人("yi", "测试乙", "SALES", "sales", "内贸");
  丙 = await 造人("bing", "测试丙", "SALES", "sales", "内贸");
  开票列表财务.add(财务.id);
  开票列表财务.add(线财务.id);
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id, 线财务.id]);
  await 写能力开关("finance-mgmt", true);
  await 写能力开关("settle-pick", true);
  const c = await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 乙.id } });
  他客户 = (await prisma.customer.create({ data: { name: "编造客户二", phone: "13900000002", salesOwnerId: 丙.id } })).id;
  void c;
  invalidateSettingsCache();
  忘掉企业版范围();
});

describe("一、谁能配每人比例（口径：只放比例，别的照旧）", () => {
  it("能配每人提成比例 = 总管理 + 两位财务；销售、销管、条线总管理、非财务只读管理员、教练、没设角色不行", async () => {
    const org = await 权限组织();
    const 能 = (u: 人) => 能配每人提成比例(u, org);
    expect({ 管: 能(管), 财务: 能(财务), 线财务: 能(线财务), 销售: 能(销售), 销管: 能(销管), 条线: 能(条线), 只读: 能(只读), 教练: 能(教练) }).toEqual({
      管: true, 财务: true, 线财务: true, 销售: false, 销管: false, 条线: false, 只读: false, 教练: false,
    });
  });

  it("反向：财务仍然改不了业务线三套、提成分配，更正不了已固定的提成（金额分配更正仍藏）", async () => {
    const org = await 权限组织();
    const p = { ownerId: 财务.id, pooledAt: null };
    expect(能改提成比例(财务, org), "业务线三套仍只有总管理").toBe(false);
    expect(能改提成(财务, p, org), "分配").toBe(false);
    expect(能更正提成(财务, org), "更正").toBe(false);
    expect(能看提成(财务, { ownerId: 乙.id }, new Set(), org), "提成卡（E-1513 财务可看）").toBe(true);
    const 订单 = await 建订单(乙, "订单反向", (await prisma.customer.findFirstOrThrow()).id);
    await prisma.entCommission.create({ data: { projectId: 订单, fixedAt: new Date(0), fixedDeal: 200000, fixedTotal: 10000, fixedMode: "结算金额", fixedRateAmount: 5, fixedCurrency: "CNY" } });
    const 行项目 = await prisma.project.findUniqueOrThrow({ where: { id: 订单 } });
    expect(await 以(财务, () => 读项目提成(财务, 行项目 as never, [], org, (id) => id, prisma)), "提成卡（E-1513 财务可看）").not.toBeNull();
    expect(await 以(财务, () => 更正动作(订单, 1, "试")), "更正入口").toMatchObject({ ok: false });
    expect(await 以(财务, () => 存提成分配(订单, { [丙.id]: 50 } as never)), "分配入口").toMatchObject({ ok: false });
    expect(await 以(财务, () => 改提成比例({ 内贸: { 底价比例: 1, 溢价比例: 2 } } as never)), "业务线三套入口").toMatchObject({ ok: false });
    expect((await 行(订单))?.fixedTotal, "金额一分没动").toBe(10000);
    expect(await prisma.entCommissionSplit.count({ where: { projectId: 订单 } }), "分配一行没写").toBe(0);
    expect(await prisma.setting.findUnique({ where: { key: "entCommissionRates" } }), "三套比例没被写").toBeNull();
  });

  it("非总管理非财务调改按人提成比例：被拒、设置一字不写", async () => {
    for (const u of [销售, 销管, 条线, 只读, 教练]) {
      expect(await 配(u, 乙, 5), `${u.name} 不该能配`).toMatchObject({ ok: false });
    }
    expect(await prisma.setting.findUnique({ where: { key: 键 } })).toBeNull();
  });

  it("写口子很窄：比例写只放 Setting——财务在 改按人 之外直接写 Setting / 项目照样被只读拦住", async () => {
    await expect(以(财务, () => prisma.setting.upsert({ where: { key: 键 }, update: { value: "{}" }, create: { key: 键, value: "{}" } }))).rejects.toThrow();
    await expect(以(财务, () => 比例写(() => prisma.project.create({ data: { name: "越权2", customerId: 他客户, ownerId: 乙.id, creatorId: 乙.id, phase: "订单", node: "生产备货", amount: 0 } })))).rejects.toThrow();
    await expect(以(财务, () => prisma.project.create({ data: { name: "越权", customerId: 他客户, ownerId: 乙.id, creatorId: 乙.id, phase: "订单", node: "生产备货", amount: 0 } }))).rejects.toThrow();
  });
});

describe("一b、比例写按键放行：只放每人提成比例那一个键", () => {
  it("同一个比例写上下文里：写每人提成比例的键放行；写业务线三套、别的 Setting 键、批量按条件写、upsert 的 create 带别的键，全部被拒、一字不写", async () => {
    await 以(财务, () => 比例写(() => prisma.setting.upsert({ where: { key: 键 }, update: { value: "{}" }, create: { key: 键, value: "{}" } })));
    expect((await prisma.setting.findUniqueOrThrow({ where: { key: 键 } })).value).toBe("{}");
    const 别的键 = ["entCommissionRates", "entSomethingElse"];
    for (const k of 别的键) {
      await expect(以(财务, () => 比例写(() => prisma.setting.upsert({ where: { key: k }, update: { value: "x" }, create: { key: k, value: "x" } }))), `upsert ${k}`).rejects.toThrow();
      await expect(以(财务, () => 比例写(() => prisma.setting.create({ data: { key: k, value: "x" } }))), `create ${k}`).rejects.toThrow();
    }
    await expect(以(财务, () => 比例写(() => prisma.setting.upsert({ where: { key: 键 }, update: { value: "x" }, create: { key: "entSomethingElse", value: "x" } }))), "where 是比例键、create 夹带别的键").rejects.toThrow();
    await expect(以(财务, () => 比例写(() => prisma.setting.updateMany({ where: { key: { startsWith: "ent" } }, data: { value: "x" } }))), "按条件批量写").rejects.toThrow();
    await expect(以(财务, () => 比例写(() => prisma.setting.deleteMany({}))), "没带键的批量删").rejects.toThrow();
    expect(await prisma.setting.findUnique({ where: { key: "entCommissionRates" } })).toBeNull();
    expect(await prisma.setting.findUnique({ where: { key: "entSomethingElse" } })).toBeNull();
    expect((await prisma.setting.findUniqueOrThrow({ where: { key: 键 } })).value).toBe("{}");
  });

  it("拒绝文案：没有权限改提成比例", async () => {
    expect(await 配(销售, 乙, 5)).toEqual({ ok: false, error: "没有权限改提成比例" });
  });
});

describe("二、财务配比例（入口：设置页 → 改按人提成比例）", () => {
  it("财务配乙的结算金额比例 5%：设置里存上、操作记录写财务名字和前后值，乙名下已确认待配比例的项目当场补固定 10000", async () => {
    const 项目 = await 建订单(乙, "订单一", 他客户);
    await prisma.setting.create({ data: { key: 键, value: JSON.stringify({ [乙.id]: { 口径: "结算金额" } }) } });
    invalidateSettingsCache();
    const r = await 配(财务, 乙, 5);
    expect(r, "财务配比例应成功").toMatchObject({ ok: true, 变了: true });
    expect((await 读按人())[乙.id]).toMatchObject({ 口径: "结算金额", 结算金额比例: 5 });
    expect(await 行(项目), "期望 200000 × 5% = 10000").toMatchObject({ fixedMode: "结算金额", fixedRateAmount: 5, fixedTotal: 10000 });
    const 日志 = await 补日志();
    expect(日志).toHaveLength(1);
    expect(日志[0]).toMatchObject({ userId: 财务.id, userName: 财务.name, entityId: 项目 });
    const 设置日志 = await prisma.auditLog.findMany({ where: { entity: "Setting", entityId: 键 } });
    expect(设置日志).toHaveLength(1);
    expect(设置日志[0]).toMatchObject({ userId: 财务.id });
    expect(设置日志[0].summary).toContain("结算金额比例 待配 → 5%");
    expect(设置日志[0].summary).toContain("补固定 1 个");
  });

  it("补到的项目范围和总管理配时相同：同样 4 个订单（含别人客户名下、财务没有业务线与带外贸线的财务读不到的），总管理配乙 / 两种财务配丙、丁，补固定的个数和金额一致", async () => {
    const 丁 = await 造人("ding", "测试丁", "SALES", "sales", "内贸");
    const 建一套 = async (负责人: 人) => {
      const ids = [await 建订单(负责人, "套-自己客户", 他客户), await 建订单(负责人, "套-别人客户", 他客户), await 建订单(负责人, "套-不在公海", 他客户)];
      const 公海 = await 建订单(负责人, "套-公海", 他客户, { pooledAt: new Date(0) });
      return { ids, 公海 };
    };
    const 甲套 = await 建一套(乙), 乙套 = await 建一套(丙), 丙套 = await 建一套(丁);
    const 总 = await 配(管, 乙, 5);
    const 财 = await 配(财务, 丙, 5);
    const 线 = await 配(线财务, 丁, 5);
    expect([总.ok, 财.ok, 线.ok]).toEqual([true, true, true]);
    const 合 = async (s: { ids: string[]; 公海: string }) => ({ 固定: await Promise.all(s.ids.map(async (id) => (await 行(id))?.fixedTotal ?? null)), 公海: (await 行(s.公海))?.fixedAt ?? null });
    expect(await 合(甲套), "总管理配").toEqual({ 固定: [10000, 10000, 10000], 公海: null });
    expect(await 合(乙套), "财务（没有业务线）配，范围应同总管理").toEqual(await 合(甲套));
    expect(await 合(丙套), "带外贸线的财务配，范围应同总管理（要靠 看全部 补到内贸的项目）").toEqual(await 合(甲套));
    expect(await 补日志()).toHaveLength(9);
  });

  it("在途：财务配比例时已固定的项目一分不动；财务把 5% 改成 6% 不再补；两人（总管理、财务）先后配，后写的比例留着、不重复固定", async () => {
    const 已固定 = await 建订单(乙, "已固定", 他客户);
    await prisma.entCommission.create({ data: { projectId: 已固定, fixedAt: new Date(1000), fixedDeal: 200000, fixedTotal: 777, fixedMode: "结算金额", fixedRateAmount: 3, fixedCurrency: "CNY" } });
    const 待 = await 建订单(乙, "待配比例", 他客户);
    await 配(财务, 乙, 5);
    expect(await 行(已固定)).toMatchObject({ fixedTotal: 777, fixedRateAmount: 3 });
    expect((await 行(待))?.fixedTotal).toBe(10000);
    await 配(管, 乙, 6);
    await 配(财务, 乙, 7);
    expect((await 读按人())[乙.id].结算金额比例, "后写的为准").toBe(7);
    expect((await 行(待))?.fixedTotal, "已固定的不重新算").toBe(10000);
    expect(await 补日志()).toHaveLength(1);
  });
});

describe("三、入口全表守卫（设置页只给财务那一张卡、不下发金额）", () => {
  it("SettingsBody：财务栏只在 只个人 + 能配每人提成比例 时给，内容只有按人数据（不带业务线三套）；SettingsView 把它放进 rates 栏并在只个人可见段里", async () => {
    const body = await readFile("src/app/(app)/settings/SettingsBody.tsx", "utf8");
    expect(body).toMatch(/财务提成比例 = org && 只个人 && business\.projectMode && 设置口\.能配每人提成比例\(me, org\)/);
    const 财务块 = body.slice(body.indexOf("const 财务提成比例 ="), body.indexOf("// 这四样互不依赖"));
    expect(财务块, "财务栏只带按人提成数据（不带业务线三套灰字占位、持有 / 金额 / 分配）").toMatch(/\? await 按人提成数据\(org\)\s*: null/);
    expect(财务块).not.toContain("读提成比例");
    const reg = await readFile("src/lib/enterprise/settings-registry.ts", "utf8");
    expect(reg).toMatch(/只个人可见段[^\n]*"rates"/);
    const view = await readFile("src/app/(app)/settings/SettingsView.tsx", "utf8");
    expect(view).toContain('key: "rates"');
  });
});
