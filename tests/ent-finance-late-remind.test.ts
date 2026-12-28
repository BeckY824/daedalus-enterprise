/**
 * T-1389：过了预计发货日没发，下一个工作日提醒生产或发运和负责人一次；发出满 7 天没签收提醒负责人一次。
 * 数据都是编的；时间用注入的固定毫秒数（第 0 天是周一，第 5、6 天是周末）。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 指定人键 } from "@/lib/enterprise/finance-people-core";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 北京日, 公司自定日key, 刷新公司自定日, 设公司自定日 } from "@/lib/enterprise/cn-workday";
import { 财务提醒扫一遍, 发货过期起算键 } from "@/lib/project/finance-board/due-remind";

const T0 = 1_900_000_000_000, 时 = 3_600_000, 天 = 24 * 时;
/** T0 + n 天的北京 10:46 */
const 第 = (n: number) => new Date(T0 + n * 天 + 9 * 时);
const 零点 = (n: number) => new Date(`${北京日(第(n))}T00:00:00+08:00`);
let 销售 = "", 财务 = "", 生产 = "", 发运 = "", 项目id = "", 客户id = "";

const 造人 = async (key: string, role: string, bizRole: string) => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return u.id;
};

const 建项目 = async (name: string) => (await prisma.project.create({ data: { name, customerId: 客户id, ownerId: 销售, creatorId: 销售, phase: "订单", node: "生产备货", contractAmount: 1000, contractCurrency: "CNY" } })).id;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(T0);
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  await 造人("dir", "ADMIN", "director");
  销售 = await 造人("s1", "SALES", "sales"); 财务 = await 造人("fin", "SALES", "admin");
  生产 = await 造人("make", "SALES", "sales"); 发运 = await 造人("send", "SALES", "sales");
  开票列表财务.add(财务);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务]);
  await setSetting(指定人键, { 财务: [财务], 生产: [生产], 发运: [发运] });
  const 客户 = await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售 } });
  客户id = 客户.id;
  项目id = await 建项目("编造订单甲");
  await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", true); await 写能力开关("finance-proof", true);
  invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); 忘掉企业版范围();
});
afterEach(() => { vi.useRealTimers(); 设公司自定日([]); 开票列表财务.delete(财务); vi.unstubAllEnvs(); vi.restoreAllMocks(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

const 单 = (data: Record<string, unknown>) => prisma.entShipment.create({ data: { projectId: 项目id, ...data } });
const 扫 = async (...日: number[]) => { for (const n of 日) { vi.setSystemTime(第(n)); await 财务提醒扫一遍(第(n)); } };
const 条 = async (userId: string, 种: "ship-late" | "sign-late") =>
  (await prisma.entNotice.findMany({ where: { userId, dedupeKey: { startsWith: `dueitem:fin:${种}:` } }, orderBy: { createdAt: "asc" } })).map((r) => r.title);
const 数 = async (种: "ship-late" | "sign-late") => Promise.all([生产, 发运, 销售, 财务].map(async (u) => (await 条(u, 种)).length));

describe("过了预计发货日没发", () => {
  it("下一个工作日提醒该办的岗位和负责人各一条，当天不发：还在备货找生产", async () => {
    await 单({ expectedAt: 零点(10) });
    await 扫(10);
    expect(await 数("ship-late")).toEqual([0, 0, 0, 0]);
    await 扫(11);
    expect(await 数("ship-late")).toEqual([1, 0, 1, 0]);
    expect(await 条(销售, "ship-late")).toEqual(["过了预计发货日还没发：编造订单甲"]);
  });
  it("放行了还没发找发运；第二天、再往后跑都不重发", async () => {
    await 单({ expectedAt: 零点(10), status: "已放行" });
    await 扫(11, 11, 14, 15, 25);
    expect(await 数("ship-late")).toEqual([0, 1, 1, 0]);
  });
  it("等财务放行找财务，不找发运；备好了还没提的只找负责人", async () => {
    await 单({ expectedAt: 零点(10), status: "待放行" });
    await 单({ projectId: await 建项目("编造订单辛"), expectedAt: 零点(10), status: "已备好" });
    await 扫(11);
    expect(await 数("ship-late")).toEqual([0, 0, 2, 1]);
  });
  it("改了预计日按新日子重新算", async () => {
    const s = await 单({ expectedAt: 零点(10) });
    await 扫(11);
    await prisma.entShipment.update({ where: { id: s.id }, data: { expectedAt: 零点(16) } });
    await 扫(16);
    expect(await 数("ship-late")).toEqual([1, 0, 1, 0]);
    await 扫(17);
    expect(await 数("ship-late")).toEqual([2, 0, 2, 0]);
  });
  it("周末、节假日到期顺到下个工作日", async () => {
    await setSetting(公司自定日key, [{ 日: 北京日(第(14)), 类型: "放假", 说明: "编造假日" }]);
    await 刷新公司自定日(true);
    await 单({ expectedAt: 零点(11) });
    await 扫(12, 13, 14);
    expect(await 数("ship-late")).toEqual([0, 0, 0, 0]);
    await 扫(15);
    expect(await 数("ship-late")).toEqual([1, 0, 1, 0]);
  });
  it("已发货、已取消、已签收、财务不同意的不提醒", async () => {
    await 单({ expectedAt: 零点(10), status: "已发货", shippedAt: 第(10) });
    await 单({ projectId: await 建项目("编造订单乙"), expectedAt: 零点(10), status: "已取消" });
    await 单({ projectId: await 建项目("编造订单丙"), expectedAt: 零点(10), status: "已签收", shippedAt: 第(9), signedAt: 第(10) });
    await 单({ projectId: await 建项目("编造订单丁"), expectedAt: 零点(10), status: "不同意" });
    await 扫(11);
    expect(await 数("ship-late")).toEqual([0, 0, 0, 0]);
    await 单({ projectId: await 建项目("编造订单戊"), expectedAt: 零点(10) });
    await 扫(11);
    expect(await 数("ship-late")).toEqual([1, 0, 1, 0]);
  });
});

describe("发出满 7 天没签收", () => {
  it("提醒负责人一次；签收过的不提醒", async () => {
    await 单({ status: "已发货", shippedAt: 第(1) });
    await 单({ projectId: await 建项目("编造订单己"), status: "已签收", shippedAt: 第(1), signedAt: 第(3) });
    await 扫(7);
    expect(await 数("sign-late")).toEqual([0, 0, 0, 0]);
    await 扫(8, 9, 16);
    expect(await 数("sign-late")).toEqual([0, 0, 1, 0]);
    expect(await 条(销售, "sign-late")).toEqual(["发货 7 天还没签收：编造订单甲"]);
  });
});

describe("上线时积压的旧单", () => {
  it("该提醒的日子在起算之前的不发，之后的照发", async () => {
    await 单({ expectedAt: 零点(2) });
    await 单({ projectId: await 建项目("编造订单庚"), status: "已发货", shippedAt: 第(1) });
    await 扫(15);
    expect(await 数("ship-late")).toEqual([0, 0, 0, 0]);
    expect(await 数("sign-late")).toEqual([0, 0, 0, 0]);
    expect((await prisma.setting.findUnique({ where: { key: 发货过期起算键 } }))?.value).toBe(JSON.stringify(北京日(第(15))));
    await 单({ projectId: await 建项目("编造订单辛"), expectedAt: 零点(15) });
    await 扫(16);
    expect(await 数("ship-late")).toEqual([1, 0, 1, 0]);
  });
});
