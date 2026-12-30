/**
 * T-1486 第三趟：判「提成待判定」前先核看不看得到项目、回收站的不给判；系统算没当场固定要说差什么。财务板块真开着。数据都是编的。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null }, 视图中: false }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/view-as", async (原) => ({ ...(await 原<object>()), 视图写拦: async () => { if (mocks.视图中) throw new Error("正在看别人的视角，不能改"); } }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 财务板块开着 } from "@/lib/project/finance-board/switch";
import { 判项目提成待判定, 标项目提成已线下结清 } from "@/app/(app)/projects/actions";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 规则 } from "@/lib/enterprise/rules";
import { 只有财务能判话 } from "@/lib/project/commission-offline-words";
import { 开票列表财务 } from "@/lib/project/finance-board/people";
import { 结算状态值 } from "@/lib/project/order-amount";
import { 确认结算 } from "@/packs/finance/lib/settle-write";
import { 北京时刻 } from "./helpers/beijing-date";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 乙: 人, 经理: 人, 财: 人;
const 造人 = async (key: string, name: string, role: string, bizRole: string, id?: string): Promise<人> => {
  const u = await prisma.user.create({ data: { id, email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line: null } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 清 = () => { invalidateSettingsCache(); 忘掉企业版范围(); };
let 客户id = "";
const 不在话 = "这个项目已经不在了，刷新看看";

const 开板 = async (开: boolean) => {
  await 写能力开关("finance-mgmt", 开); await 写能力开关("finance-board", 开);
  清(); 清能力缓存(); await 载入能力开关();
  expect(财务板块开着()).toBe(开);
};
const T0 = 北京时刻("2000-01-01 10:00");
const 备 = async ({ 底价 = true, 确认 = true, ...x }: { 底价?: boolean; 确认?: boolean; deletedAt?: Date } = {}) => {
  const p = await prisma.project.create({ data: {
    name: "编造订单", customerId: 客户id, ownerId: 乙.id, creatorId: 乙.id, phase: "订单", node: "生产备货", result: "交付结清", amount: 150000, currency: "CNY",
    commissionOfflinePendingAt: new Date(+T0 - 1000),
    ...(确认 ? { settleStatus: 结算状态值.已确认, settleAmount: 150000, settleCurrency: "CNY", settleConfirmedAt: new Date(+T0 - 500) } : {}),
    ...x,
  } });
  if (底价) await prisma.entCommission.create({ data: { projectId: p.id, basePrice: 100000, basePriceCurrency: "CNY", updatedById: 乙.id } });
  return p.id;
};
const 读 = (id: string) => prisma.project.findUniqueOrThrow({ where: { id }, select: { commissionOfflinePendingAt: true, commissionOfflineSettledAt: true } });
const 固定于 = async (id: string) => (await prisma.entCommission.findUnique({ where: { projectId: id } }))?.fixedAt ?? null;
const 判 = (u: 人, id: string, 选: "线下" | "系统算" = "系统算") => 以(u, () => 判项目提成待判定(id, 选));
const 打不开的财务 = async () => {
  await prisma.entMember.update({ where: { userId: 财.id }, data: { bizRole: "sales" } });
  await prisma.user.update({ where: { id: 财.id }, data: { role: "SALES" } });
  财 = { ...财, role: "SALES" };
  清();
};

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); mocks.视图中 = false;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  乙 = await 造人("s1", "测试销售甲", "SALES", "sales");
  经理 = await 造人("mg", "测试销售管理", "SALES", "sales_mgr");
  await prisma.entMember.update({ where: { userId: 乙.id }, data: { managerId: 经理.id } });
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  财 = await 造人("fin", "测试财务", "ADMIN", "admin", [...开票列表财务][0]);
  await setSetting(可标已开票键, [财.id]);
  客户id = (await prisma.customer.create({ data: { name: "编造客户", phone: "13900000002", salesOwnerId: 乙.id } })).id;
  清();
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });

describe.each([true, false])("判待定：打不打得开、在不在（财务板块开着 = %s）", (开) => {
  beforeEach(() => 开板(开));
  it("打得开的财务、系统管理员能判；负责人、销售管理被拒", async () => {
    const a = await 备(), b = await 备();
    expect(await 判(财, a, "线下")).toMatchObject({ ok: true, 变了: true });
    expect(await 判(管, b, "线下")).toMatchObject({ ok: true, 变了: true });
    const c = await 备();
    for (const u of [乙, 经理]) expect(await 判(u, c)).toEqual({ ok: false, error: 只有财务能判话 });
  });
  it("打不开项目的财务被拒，回话和项目不在了同一句，库里没动", async () => {
    await 打不开的财务();
    const id = await 备();
    expect(await 判(财, id, "线下")).toEqual({ ok: false, error: 不在话 });
    expect(await 判(财, id)).toEqual({ ok: false, error: 不在话 });
    expect((await 读(id)).commissionOfflinePendingAt).not.toBeNull();
    expect(await 固定于(id)).toBeNull();
  });
  it("回收站里的项目不能判，也不能标线下结清", async () => {
    const id = await 备({ deletedAt: T0 });
    expect(await 判(财, id, "线下")).toEqual({ ok: false, error: 不在话 });
    expect(await 判(管, id)).toEqual({ ok: false, error: 不在话 });
    expect(await 以(管, () => 标项目提成已线下结清(id, true))).toEqual({ ok: false, error: 不在话 });
    expect(await prisma.auditLog.count({ where: { entityId: id } })).toBe(0);
  });
});

describe("系统算（财务板块开着）", () => {
  beforeEach(() => 开板(true));
  it("结算确认、底价已填：当场固定，不带提示", async () => {
    const id = await 备();
    const r = await 判(财, id);
    expect(r).toMatchObject({ ok: true, 固定了: true });
    expect(r).not.toHaveProperty("提示");
    expect(await 固定于(id)).not.toBeNull();
  });
  it.each([
    { name: "结算没确认", 设: { 确认: false }, 有: ["结算还没确认", "财务"], 无: ["底价没填"] },
    { name: "底价没填", 设: { 底价: false }, 有: ["底价没填", "项目负责人"], 无: ["结算还没确认"] },
    { name: "两样都没有", 设: { 确认: false, 底价: false }, 有: ["结算还没确认", "底价没填"], 无: [] },
  ])("$name：说清差什么、谁去补", async ({ 设, 有, 无 }) => {
    const id = await 备(设);
    const r = await 判(财, id);
    expect(r).toMatchObject({ ok: true, 固定了: false });
    const 话 = (r as { 提示?: string }).提示 ?? "";
    for (const s of 有) expect(话).toContain(s);
    for (const s of 无) expect(话).not.toContain(s);
    expect(await 固定于(id)).toBeNull();
  });
  it("看别人视角时不能判", async () => {
    const id = await 备();
    mocks.视图中 = true;
    expect(await 判(财, id).then((r) => r.ok, () => false)).toBe(false);
    expect((await 读(id)).commissionOfflinePendingAt).not.toBeNull();
  });
  it("两人同时选只成一次", async () => {
    const id = await 备();
    mocks.user = { ...财 };
    const 果 = await Promise.all([以谁的身份(财.id, () => 判项目提成待判定(id, "系统算")), 以谁的身份(财.id, () => 判项目提成待判定(id, "线下"))]);
    expect(果.filter((r) => r.ok && "变了" in r && r.变了)).toHaveLength(1);
    expect(await prisma.auditLog.count({ where: { entityId: id, action: { startsWith: "commission-pending-" } } })).toBe(1);
  });
});

describe("系统算没固定、结算没确认：不叫人撤销还没做的确认", () => {
  beforeEach(async () => {
    await 开板(true);
    await 写能力开关("settle-pick", true); 清能力缓存(); await 载入能力开关();
  });
  const 配 = async (人: Record<string, unknown>, 项们?: { 项: string; 号: string }[]) => {
    await setSetting("entCommissionRatesByUser", { [乙.id]: 人 });
    if (项们) await setSetting("entCommissionFormulaByUser", { [乙.id]: { 版本: 1, 行: [{ 比例: 10, 项们 }], 下限: null, 上限: null } });
    清();
  };
  const 公式项 = [{ 项: "结算金额", 号: "+" }, { 项: "底价", 号: "-" }];
  const 提 = async (id: string) => {
    const r = await 判(财, id);
    expect(r).toMatchObject({ ok: true, 固定了: false });
    const 话 = (r as { 提示?: string }).提示 ?? "";
    expect(话).toContain("结算还没确认");
    expect(话).not.toContain("撤销结算确认");
    return 话;
  };
  it.each([true, false])("公式口径（结算金额填了 %s）：只说结算还没确认，确认后自动固定", async (填了) => {
    await 配({ 口径: "公式" }, 公式项);
    const id = await 备({ 确认: false });
    const 待确认 = () => prisma.project.update({ where: { id }, data: { settleStatus: 结算状态值.待确认, settleAmount: 150000, settleCurrency: "CNY" } });
    if (填了) await 待确认();
    expect(await 提(id)).not.toContain("没固定；现在补齐了");
    if (!填了) await 待确认();
    expect(await 以(财, () => 确认结算(财, id, { 结算金额: 150000, 币种: "CNY", 底价: 100000, 底价币种: "CNY" } as never))).toMatchObject({ ok: true });
    expect(await 固定于(id)).not.toBeNull();
  });
  it("公式口径、哪个金额都没填：叫人先改好再确认", async () => {
    await 配({ 口径: "公式" }, 公式项);
    expect(await 提(await 备({ 确认: false, amount: 0 } as never))).toContain("结算金额没填；请先改好再确认");
  });
  it("溢价分档认不出来：叫人先配好再确认", async () => {
    await 配({ 溢价分档: "坏" });
    expect(await 提(await 备({ 确认: false }))).toContain("请先配好再确认");
  });
});

describe("判定结果的通知（财务板块开着）", () => {
  beforeEach(() => 开板(true));
  const 正文 = async (id: string) => (await prisma.entNotice.findFirstOrThrow({ where: { dedupeKey: { startsWith: `commission-judged:${id}` }, userId: 乙.id } })).body;
  it.each(["线下", "系统算"] as const)("选%s：财务选的写财务确认，系统管理员选的不写是谁", async (选) => {
    const a = await 备(), b = await 备();
    await 判(财, a, 选); await 判(管, b, 选);
    expect(await 正文(a)).toContain("财务确认");
    expect(await 正文(b)).not.toContain("财务");
    expect(await 正文(b)).toContain("这单提成");
  });
});
