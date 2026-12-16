/**
 * 193 签约日期接力（T-0431）：老订单补了签约日期算业绩；业绩 / 数据页 / 首页 / 渠道同一个答案；推进到订单在弹窗里补；各角色。
 * 全程固定年份（数字拼）和注入的日期，不依赖真实今天（只有「不能填未来」那条用远期年份）。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { getBusiness } from "@/lib/business";
import { runQuery, type 签约组成 } from "@/lib/report-run";
import { 项目一段 } from "../src/app/(app)/overview/project-stats";
import { 首页卡条件 } from "@/lib/project/home-cards";
import { 存签约日期 } from "@/lib/project/sign-date-db";
import { 改节点 } from "@/lib/project/db";
import { 订单时间 } from "@/lib/review/metrics";
import { 统计起算key } from "@/lib/enterprise/stats-start";
import { 进订单要签约日期话, 签约日期未来话, 订单清空话 } from "@/lib/project/sign-date";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: string | null };
const 年 = 2001, 过去年 = 年; // 取数按真实「现在」封顶（report-run dateWhere），所以用过去的固定年份
const 北京日 = (y: number, m: number, d: number) => new Date(`${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}T00:00:00+08:00`);
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
let 管: 人, 甲: 人, 乙: 人, 经理: 人, 客户: string;
let 有留痕无日 = "", 有留痕早填 = "", 老填 = "", 老没填 = "", 老异常 = "", 老隐藏 = "";

const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line: null } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 建 = async (name: string, o: Record<string, unknown> = {}) =>
  (await prisma.project.create({ data: { name, customerId: 客户, ownerId: 甲.id, creatorId: 甲.id, phase: "订单", node: "生产备货", amount: 100, currency: "CNY", ...o } as never })).id;
const 留痕 = (projectId: string, at: Date) =>
  prisma.projectNodeLog.create({ data: { projectId, userId: 甲.id, kind: "node", fromPhase: "商机", fromNode: "首款到账", toPhase: "订单", toNode: "生产备货", at } });

/** 五月、六月各自的「签约单数 / 金额」+ 数据页转订单 + 首页本月赢单 + 渠道订单时间，同一个口径看四处 */
async function 四处(月: number) {
  const b = await getBusiness();
  const 入参 = { from: `${年}-${String(月).padStart(2, "0")}-01`, to: `${年}-${String(月).padStart(2, "0")}-28` };
  const 组成: 签约组成 = { 按项目: true, 总笔数: 0, 不计金额笔数: 0, 没登记签订日期: 0, 笔们: [] } as never;
  const 单 = await 以(管, () => runQuery({ metric: "contract_count", groupBy: null, ...入参 }, b, undefined, undefined, 组成));
  const 钱 = await 以(管, () => runQuery({ metric: "contract_amount", groupBy: null, ...入参 }, b));
  const 段 = await 以(管, () => 项目一段(北京日(年, 月, 1), new Date(北京日(年, 月 + 1, 1).getTime() - 1), "month", "CNY"));
  const 卡 = await 以(管, () => prisma.project.count({ where: 首页卡条件("month-won", {} as never, {} as never, 北京日(年, 月, 15)) }));
  return { 单数: 单[0]?.value ?? 0, 金额: 钱[0]?.value ?? 0, 转订单: 段.合计.转订单, 首页: 卡, 组成 };
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  甲 = await 造人("s1", "测试销售甲", "SALES", "sales");
  乙 = await 造人("s2", "测试销售乙", "SALES", "sales");
  经理 = await 造人("mg", "测试销售管理", "SALES", "sales_mgr");
  await setSetting("business", { projectMode: true });
  客户 = (await prisma.customer.create({ data: { name: "编造客户", phone: "13900000003", salesOwnerId: 甲.id } })).id;
  // 一：有留痕、没填签约日期（五月进订单）
  有留痕无日 = await 建("有留痕没填"); await 留痕(有留痕无日, 北京日(年, 5, 10));
  // 二：有留痕、五月进订单，之后补了六月的签约日期
  有留痕早填 = await 建("有留痕早填"); await 留痕(有留痕早填, 北京日(年, 5, 11));
  // 三：老订单（导入时就是订单，没有留痕）：先不填
  老填 = await 建("老订单"); 
  老没填 = await 建("老订单没填");
  老异常 = await 建("老订单异常", { result: "异常状态" });
  老隐藏 = await 建("老订单隐藏", { historyHideAt: 北京日(年, 1, 1) });
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

describe("没人填：各处的数和改前逐分一致（上线当天数不变）", () => {
  it("五月：留痕那两单；六月：0；老订单（没留痕）不数", async () => {
    const 五 = await 四处(5), 六 = await 四处(6);
    expect([五.单数, 五.金额, 五.转订单, 五.首页]).toEqual([2, 200, 2, 2]);
    expect([六.单数, 六.金额, 六.转订单, 六.首页]).toEqual([0, 0, 0, 0]);
  });
});

describe("补了签约日期以后四处一起动、数对得上", () => {
  it("有留痕的单补了六月日期：五月少一单、六月多一单；老订单补了六月日期也进六月（一个项目只数一次）", async () => {
    await prisma.project.update({ where: { id: 有留痕早填 }, data: { signDate: 北京日(年, 6, 2) } });
    await prisma.project.update({ where: { id: 老填 }, data: { signDate: 北京日(年, 6, 5) } });
    const 五 = await 四处(5), 六 = await 四处(6);
    expect([五.单数, 五.金额, 五.转订单, 五.首页]).toEqual([1, 100, 1, 1]);
    expect([六.单数, 六.金额, 六.转订单, 六.首页]).toEqual([2, 200, 2, 2]);
    expect(六.组成.笔们.map((x) => x.签约日期).sort()).toEqual([`${年}-06-02`, `${年}-06-05`]);
    expect(订单时间({ phase: "订单", createdAt: 北京日(年, 1, 1), signDate: 北京日(年, 6, 5), 节点们: [] })?.getTime()).toBe(北京日(年, 6, 5).getTime());
  });
  it("老订单补的是五月：只在五月，不在六月；没填的老订单、隐藏标记那批补了也不数", async () => {
    await prisma.project.update({ where: { id: 老填 }, data: { signDate: 北京日(年, 5, 20) } });
    await prisma.project.update({ where: { id: 老隐藏 }, data: { signDate: 北京日(年, 5, 20) } });
    const 五 = await 四处(5), 六 = await 四处(6);
    expect([五.单数, 五.转订单, 五.首页]).toEqual([3, 3, 3]);
    expect([六.单数, 六.转订单, 六.首页]).toEqual([0, 0, 0]);
  });
  it("232：商机阶段先填了签约日期的项目（没进过订单）：数据页、本月赢单、业绩、渠道都不多一单", async () => {
    await 建("商机先填", { phase: "商机", node: "首款到账", signDate: 北京日(年, 6, 8) });
    const 六 = await 四处(6);
    expect([六.单数, 六.金额, 六.转订单, 六.首页]).toEqual([0, 0, 0, 0]);
  });
  it("异常状态：老订单补了日期，金额不计、单数照有留痕的订单一样（同一套）", async () => {
    await prisma.project.update({ where: { id: 老异常 }, data: { signDate: 北京日(年, 6, 7) } });
    const 六 = await 四处(6);
    expect([六.单数, 六.金额]).toEqual([1, 0]);
  });
  it("起算日只按项目建档日截（232：不再按签约日期再截一道）：建档在起算日之后的老订单，签约日期早于起算日也进", async () => {
    await prisma.project.update({ where: { id: 老填 }, data: { signDate: 北京日(年, 6, 3), createdAt: 北京日(年, 6, 10) } });
    await prisma.project.update({ where: { id: 老没填 }, data: { signDate: 北京日(年, 6, 9), createdAt: 北京日(年, 6, 10) } });
    await setSetting(统计起算key, `${年}-06-05`); invalidateSettingsCache();
    expect((await 四处(6)).转订单).toBe(2);
  });
});

describe("填签约日期：各角色与规则", () => {
  const 存 = (谁: 人, id: string, 日: unknown) => 以(谁, () => 存签约日期(谁, id, 日, 北京日(过去年 + 1, 1, 1)));
  it("负责的销售能填、改、清，且写操作日志；别的销售不能", async () => {
    expect(await 存(甲, 老填, `${过去年}-06-02`)).toMatchObject({ ok: true, 变了: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 老填 } })).signDate?.getTime()).toBe(北京日(过去年, 6, 2).getTime());
    expect(await prisma.auditLog.count({ where: { entityId: 老填, summary: { contains: "签约日期" } } })).toBe(1);
    expect(await 存(乙, 老填, `${过去年}-06-03`)).toMatchObject({ ok: false });
    expect(await 存(甲, 老填, null)).toEqual({ ok: false, error: 订单清空话 }); // 232：订单阶段不许清空（原来能清）
  });
  it("232：订单阶段的签约日期只许改、不许清空；不在订单阶段的还能清", async () => {
    await 存(甲, 老填, `${过去年}-06-02`);
    expect(await 存(甲, 老填, null)).toEqual({ ok: false, error: 订单清空话 });
    expect(await 存(甲, 老填, "")).toEqual({ ok: false, error: 订单清空话 });
    expect(await 存(甲, 老填, `${过去年}-06-03`)).toMatchObject({ ok: true, 变了: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 老填 } })).signDate?.getTime()).toBe(北京日(过去年, 6, 3).getTime());
    const 商 = await prisma.project.create({ data: { name: "商机先填", customerId: 客户, ownerId: 甲.id, creatorId: 甲.id, phase: "商机", node: "首款到账", signDate: 北京日(过去年, 6, 2) } });
    expect(await 存(甲, 商.id, null)).toMatchObject({ ok: true, 变了: true });
  });
  it("总管理、销售管理：按能管项目的现有规则（总管理能，销售管理管下属）", async () => {
    expect(await 存(管, 老填, `${过去年}-06-02`)).toMatchObject({ ok: true });
    expect(await 存(经理, 老没填, `${过去年}-06-02`)).toMatchObject({ ok: false }); // 甲不是他的下属
  });
  it("未来日期、不可能的日期不认", async () => {
    expect(await 存(甲, 老填, `${过去年 + 4}-01-01`)).toEqual({ ok: false, error: 签约日期未来话 });
    expect(await 存(甲, 老填, `${过去年}-13-01`)).toMatchObject({ ok: false });
  });
});

describe("推进到订单：缺签约日期在推进当场填", () => {
  const 商机 = async () => (await prisma.project.create({ data: { name: "商机一单", customerId: 客户, ownerId: 甲.id, creatorId: 甲.id, phase: "商机", node: "首款到账", amount: 100, currency: "CNY" } })).id;
  it("不带日期：拦并说清；带了：一次推进并写上签约日期；带未来日期：拦", async () => {
    const id = await 商机();
    const 到 = { phase: "订单", node: "生产备货" };
    expect(await 以(甲, () => 改节点(甲, id, 到))).toEqual({ ok: false, error: 进订单要签约日期话 });
    expect(await 以(甲, () => 改节点(甲, id, 到, undefined, { 签约日期: `${2099}-01-01` }))).toEqual({ ok: false, error: 签约日期未来话 });
    expect(await 以(甲, () => 改节点(甲, id, 到, undefined, { 签约日期: `${过去年}-06-02` }))).toMatchObject({ ok: true });
    const p = await prisma.project.findUniqueOrThrow({ where: { id } });
    expect([p.phase, p.signDate?.getTime()]).toEqual(["订单", 北京日(过去年, 6, 2).getTime()]);
  });
  it("232：从页面推进（改项目节点）写的操作日志，摘要和 detail 带上签约日期", async () => {
    const { 改项目节点 } = await import("../src/app/(app)/projects/actions");
    const id = await 商机();
    const r = await 以(甲, () => 改项目节点(id, { phase: "订单", node: "生产备货" }, null, null, null, `${过去年}-06-02`));
    expect(r).toMatchObject({ ok: true });
    const 志 = await prisma.auditLog.findFirstOrThrow({ where: { entityId: id, summary: { contains: "改到 订单" } } });
    expect(志.summary).toContain(`签约日期 ${过去年}-06-02`);
    expect(JSON.parse(String(志.detail)).签约日期).toBe(`${过去年}-06-02`);
  });
  it("已有签约日期的项目推进不用再填；已在订单阶段还空着的，改别的节点不挡", async () => {
    const id = await 商机();
    await prisma.project.update({ where: { id }, data: { signDate: 北京日(过去年, 6, 2) } });
    expect(await 以(甲, () => 改节点(甲, id, { phase: "订单", node: "生产备货" }))).toMatchObject({ ok: true });
    expect(await 以(甲, () => 改节点(甲, 老没填, { phase: "订单", node: "物流运输" }))).not.toEqual({ ok: false, error: 进订单要签约日期话 });
  });
});
