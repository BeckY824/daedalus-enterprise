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
import { 只看某人键 } from "@/lib/project-core/org-core";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 北京日, 公司自定日key, 刷新公司自定日, 设公司自定日 } from "@/lib/enterprise/cn-workday";
import { 财务提醒扫一遍, 发货过期起算键 } from "@/packs/finance/lib/board/due-remind";
import { 消息现况们 } from "@/lib/enterprise/notice-live";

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

describe("记了客户退回的批次", () => {
  it("满 7 天不催签收", async () => {
    await 单({ status: "已发货", shippedAt: 第(1), returnedAt: 第(2), returnReason: "编造" });
    await 扫(7, 8, 9);
    expect(await 数("sign-late")).toEqual([0, 0, 0, 0]);
  });
  it("去掉退回又照催", async () => {
    const s = await 单({ status: "已发货", shippedAt: 第(1), returnedAt: 第(2), returnReason: "编造" });
    await 扫(8);
    await prisma.entShipment.update({ where: { id: s.id }, data: { returnedAt: null, returnReason: null } });
    await 扫(9);
    expect(await 数("sign-late")).toEqual([0, 0, 1, 0]);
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

describe("T-1467：正文说清等谁办，要财务动手的进「要处理」", () => {
  const 迟到行 = (userId: string) => prisma.entNotice.findFirstOrThrow({ where: { userId, dedupeKey: { startsWith: "fin-remind:" } } });
  const 现况 = async (userId: string) => { const r = await 迟到行(userId); return (await 消息现况们({ id: userId, role: "SALES" }, [r], 第(11)))[r.id].态; };
  it.each([
    ["待备货", "等生产备货"], ["已备好", "等负责人提交发货"], ["待放行", "等财务放行"], ["已放行", "等发运安排发货"], ["已安排", "等发运发货"],
  ])("%s：%s", async (status, 话) => {
    await 单({ expectedAt: 零点(10), status });
    await 扫(11);
    expect((await 迟到行(销售)).body).toBe(`预计发货日 ${北京日(第(10))}，现在是「${status}」，${话}`);
  });
  it("待放行：财务要处理，负责人只看；放行后财务那条退出", async () => {
    const s = await 单({ expectedAt: 零点(10), status: "待放行" });
    await 扫(11);
    expect(await 现况(财务)).toBe("要办");
    expect(await 现况(销售)).toBe("只看");
    await prisma.entShipment.update({ where: { id: s.id }, data: { status: "已放行" } });
    expect(await 现况(财务)).toBe("只看");
  });
  it.each([
    ["丢单", { result: "丢单" }], ["退回商机", { phase: "商机", node: "方案报价" }], ["进公海", { pooledAt: 第(11) }],
  ])("提醒后项目%s：财务那条退出", async (_名, data) => {
    await 单({ expectedAt: 零点(10), status: "待放行" });
    await 扫(11);
    expect(await 现况(财务)).toBe("要办");
    await prisma.project.update({ where: { id: 项目id }, data });
    expect(await 现况(财务)).not.toBe("要办");
  });
  it("提醒后订单取消等财务核：财务那条退出", async () => {
    await 单({ expectedAt: 零点(10), status: "待放行" });
    await 扫(11);
    await prisma.entProjectFinance.upsert({ where: { projectId: 项目id }, create: { projectId: 项目id, cancelStatus: "待确认" }, update: { cancelStatus: "待确认" } });
    expect(await 现况(财务)).not.toBe("要办");
  });
  it("提醒后预计发货日改到以后：旧那条退出；再过期只有新的一条要办，放行后都退", async () => {
    const s = await 单({ expectedAt: 零点(10), status: "待放行" });
    await 扫(11);
    await prisma.entShipment.update({ where: { id: s.id }, data: { expectedAt: 零点(16) } });
    expect(await 现况(财务)).toBe("只看");
    await 扫(17);
    const 全 = async () => {
      const 行 = await prisma.entNotice.findMany({ where: { userId: 财务, dedupeKey: { startsWith: "fin-remind:" } }, orderBy: { createdAt: "asc" } });
      const 态 = await 消息现况们({ id: 财务, role: "SALES" }, 行, 第(17));
      return 行.map((r) => 态[r.id].态);
    };
    expect(await 全()).toEqual(["只看", "要办"]);
    await prisma.entShipment.update({ where: { id: s.id }, data: { status: "已放行" } });
    expect(await 全()).toEqual(["只看", "只看"]);
  });
  it("不用财务动手的步骤：生产、负责人都只看", async () => {
    await 单({ expectedAt: 零点(10), status: "待备货" });
    await 扫(11);
    expect(await 现况(生产)).toBe("只看");
    expect(await 现况(销售)).toBe("只看");
  });
  it("提醒后才推进到待放行：财务自己负责的项目进要处理", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { ownerId: 财务 } });
    const s = await 单({ expectedAt: 零点(10), status: "待备货" });
    await 扫(11);
    expect(await 现况(财务)).toBe("只看");
    await prisma.entShipment.update({ where: { id: s.id }, data: { status: "待放行" } });
    expect(await 现况(财务)).toBe("要办");
  });
});

describe("T-1527：生产、发运名单空着时给系统管理员", () => {
  let 管 = "";
  beforeEach(async () => { 管 = (await prisma.user.findUniqueOrThrow({ where: { email: "dir@x" } })).id; });
  const 名单 = async (生: string[], 运: string[]) => { await setSetting(指定人键, { 财务: [财务], 生产: 生, 发运: 运 }); invalidateSettingsCache(); 忘掉企业版范围(); };
  /** 这一类提醒：谁收到、正文整句（每人几条就列几条） */
  const 收到 = async (种: "ship-late" | "ship-due") => {
    const 行 = await prisma.entNotice.findMany({ where: { dedupeKey: { startsWith: `dueitem:fin:${种}:` } } });
    return 行.map((r) => [r.userId, r.body]).sort();
  };
  const 排 = (...行: [string, string][]) => 行.sort();
  const 代办 = (名: string) => `。${名}还没设人，请代办。到「设置」的「特殊职责」里加上人，以后就直接发给他们。`;
  const 过期文 = (status: string, 话: string) => `预计发货日 ${北京日(第(10))}，现在是「${status}」，${话}`;
  const 已放行文 = () => 过期文("已放行", "等发运安排发货");

  it("名单有人：照旧发给名单上的人，系统管理员不多收", async () => {
    await 单({ expectedAt: 零点(10), status: "已放行" });
    await 扫(11);
    expect(await 收到("ship-late")).toEqual(排([发运, 已放行文()], [销售, 已放行文()]));
  });
  it("名单空：系统管理员代收，正文写请代办；同一天扫两遍不重发", async () => {
    await 名单([生产], []);
    await 单({ expectedAt: 零点(10), status: "已放行" });
    await 扫(11, 11);
    expect(await 收到("ship-late")).toEqual(排([管, 已放行文() + 代办("发运名单")], [销售, 已放行文()]));
  });
  it("名单有人但全停用：按名单空处理", async () => {
    await prisma.user.update({ where: { id: 发运 }, data: { active: false } });
    忘掉企业版范围();
    await 单({ expectedAt: 零点(10), status: "已放行" });
    await 扫(11);
    expect(await 收到("ship-late")).toEqual(排([管, 已放行文() + 代办("发运名单")], [销售, 已放行文()]));
  });
  it("负责人自己就是系统管理员：只收一条", async () => {
    await 名单([生产], []);
    await prisma.project.update({ where: { id: 项目id }, data: { ownerId: 管 } });
    await 单({ expectedAt: 零点(10), status: "已放行" });
    await 扫(11);
    expect(await 收到("ship-late")).toEqual([[管, 已放行文() + 代办("发运名单")]]);
  });
  it("待备货时生产名单空", async () => {
    await 名单([], [发运]);
    await 单({ expectedAt: 零点(10), status: "待备货" });
    await 扫(11);
    const 文 = 过期文("待备货", "等生产备货");
    expect(await 收到("ship-late")).toEqual(排([管, 文 + 代办("生产管理名单")], [销售, 文]));
  });
  it("前 2 天提醒两份名单都空：系统管理员收一条，两份名单都点到", async () => {
    await 名单([], []);
    await 单({ expectedAt: 零点(10) });
    await 扫(8);
    expect(await 收到("ship-due")).toEqual([[管, `预计发货日 ${北京日(第(10))}` + 代办("生产管理名单和发运名单")]]);
  });
  // 进名单时拦教练和「只看某人」，进了以后再改的拦不住：里面没一个办得了的，也给系统管理员
  const 没人办 = (名: string) => 代办(名).replace("还没设人", "里现在没有能办的人");
  const 改完 = () => { invalidateSettingsCache(); 忘掉企业版范围(); };
  it("名单里的人后来设了只看某人：过期给系统管理员，正文不说没设人", async () => {
    await setSetting(只看某人键, { [发运]: 销售 }); 改完();
    await 单({ expectedAt: 零点(10), status: "已放行" });
    await 扫(11);
    expect(await 收到("ship-late")).toEqual(排([管, 已放行文() + 没人办("发运名单")], [销售, 已放行文()]));
  });
  it("名单里的人后来转成销售教练：同上", async () => {
    await prisma.entMember.update({ where: { userId: 发运 }, data: { bizRole: "coach" } }); 改完();
    await 单({ expectedAt: 零点(10), status: "已放行" });
    await 扫(11);
    expect(await 收到("ship-late")).toEqual(排([管, 已放行文() + 没人办("发运名单")], [销售, 已放行文()]));
  });
  it("两份名单的人都办不了：前 2 天系统管理员收一条", async () => {
    await setSetting(只看某人键, { [发运]: 销售, [生产]: 销售 }); 改完();
    await 单({ expectedAt: 零点(10) });
    await 扫(8);
    expect(await 收到("ship-due")).toEqual([[管, `预计发货日 ${北京日(第(10))}` + 没人办("生产管理名单和发运名单")]]);
  });
});
