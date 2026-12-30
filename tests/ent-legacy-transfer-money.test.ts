/**
 * T-0219 留存划转 · 钱、业绩、必填豁免、拦截（派单稿用例 1–14；旧分支带来的流程用例在 ent-legacy-transfer.test.ts）。
 * 时钟全部注入：固定年份用数字拼，不依赖真实今天；数据都是编的。
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const 罐 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null }, 视图: false }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 罐.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/packs/feishu/lib/feishu-push", () => ({ 推通知们: async () => {} }));
vi.mock("@/lib/enterprise/view-as", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/view-as")>();
  return { ...m, 视图写拦: async (动作?: string) => { if (罐.视图) throw new m.视图只读错误(); return m.视图写拦(动作); } };
});

import { defaultClient as raw, prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { getBusiness } from "@/lib/business";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 权限组织 } from "@/lib/enterprise/org";
import { 字典of } from "@/lib/project/nodes";
import { 默认组织规则 } from "@/lib/project/org-rules";
import { 改节点 } from "@/lib/project/db";
import { 存项目底价, 补底价键 } from "@/packs/finance/lib/commission-db";
import { 标提成已线下结清 } from "@/packs/finance/lib/commission-offline";
import { 确认结算 } from "@/packs/finance/lib/settle-write";
import { 改按人提成比例 } from "@/packs/finance/ui/projects/commission-actions";
import { 是导入项目, 导入项目ids } from "@/lib/project/imported-db";
import { 未填签约日期条件 } from "@/lib/project/sign-date";
import { 首页卡条件 } from "@/lib/project/home-cards";
import { 数没填签约两类 } from "@/lib/project/home-cards-db";
import { runQuery } from "@/lib/report-run";
import { 项目一段 } from "@/packs/board/ui/overview/project-stats";
import { 一段合计, 留痕转化数 } from "@/lib/review/metrics";
import { 点评进展种类 } from "@/lib/enterprise/review-progress-notice";
import { 发起划转, 撤回划转, 批准划转, 待我审的划转, 读划转状态 } from "@/lib/enterprise/legacy-transfer";
import { beijingDay } from "@/lib/business-clock";
import { 申请划转, 批准划转申请 } from "@/app/(app)/projects/legacy-actions";

type 人 = typeof 罐.user;
type 位 = { phase: string; node: string };
const 年 = 2001;
const 北京日 = (月: number, 日: number, 时 = 0) => new Date(new Date(`${年}-${String(月).padStart(2, "0")}-${String(日).padStart(2, "0")}T00:00:00+08:00`).getTime() + 时 * 3_600_000);
const 日串 = (月: number, 日: number) => `${年}-${String(月).padStart(2, "0")}-${String(日).padStart(2, "0")}`;
const T0 = 北京日(6, 15, 10), 批时 = 北京日(6, 15, 11);
const 字典 = 字典of(true);
const 订单一: 位 = { phase: "订单", node: 字典.节点们.订单[0] }, 订单二: 位 = { phase: "订单", node: 字典.节点们.订单[1] };
const 商机末: 位 = { phase: "商机", node: 字典.节点们.商机.at(-1)! }, 线索一: 位 = { phase: "线索", node: 字典.节点们.线索[0] };

let 管: 人, 上级: 人, 甲: 人, 乙: 人, 客户: string;
const 造人 = async (key: string, name: string, role: string, bizRole: string, managerId?: string): Promise<人> => {
  const u = await raw.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole, managerId: managerId ?? null } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { 罐.user = { ...u }; return 以谁的身份(u.id, fn); };
const 建 = async (o: Record<string, unknown> = {}) =>
  (await raw.project.create({ data: { name: "编造留存项目", customerId: 客户, ownerId: 甲.id, creatorId: 甲.id, ...商机末, amount: 120000, currency: "CNY", legacyAt: 北京日(1, 1), createdAt: 北京日(1, 1), ...o } as never })).id;
const 读 = (id: string) => raw.project.findUniqueOrThrow({ where: { id } });
const 提成 = (id: string) => raw.entCommission.findUnique({ where: { projectId: id } });
const 申请 = (id: string, 到: 位, 签约?: string, 现在 = T0) =>
  以(甲, async () => 发起划转(甲, await 权限组织(), id, 到, "搬迁时已在这一步", 字典, 现在, 签约));
const 批 = (申请id: string, 现在 = 批时) => 以(上级, async () => 批准划转(上级, await 权限组织(), 申请id, 字典, false, 现在));
/** 申请并批准，成功才往下 */
async function 划(id: string, 到: 位, 签约?: string, 现在 = 批时) {
  const r = await 申请(id, 到, 签约, new Date(现在.getTime() - 60_000));
  if (!r.ok) throw new Error(r.error);
  expect(await 批(r.id, 现在)).toMatchObject({ ok: true });
  return r.id;
}
const 底价 = (id: string, 数 = 100000) => raw.entCommission.create({ data: { projectId: id, basePrice: 数, basePriceCurrency: "CNY", updatedById: 甲.id } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  罐.视图 = false;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  上级 = await 造人("mg", "测试上级", "MANAGER", "sales_mgr", 管.id);
  甲 = await 造人("s1", "测试销售甲", "SALES", "sales", 上级.id);
  乙 = await 造人("s2", "测试销售乙", "SALES", "sales", 上级.id);
  await setSetting("business", { projectMode: true });
  客户 = (await raw.customer.create({ data: { name: "编造客户", phone: "13900000003", salesOwnerId: 甲.id } })).id;
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); 清能力缓存(); invalidateSettingsCache(); 忘掉企业版范围(); });

describe("划到订单不算提成", () => {
  it("1 有底价的划到订单：不固定、打线下结清（审核人、批准时刻）、留操作日志；没底价的不发补底价提醒，旧提醒标已读", async () => {
    const id = await 建(); await 底价(id);
    const 申 = await 划(id, 订单一);
    expect(await 提成(id)).toMatchObject({ basePrice: 100000, fixedAt: null });
    const p = await 读(id);
    expect(p).toMatchObject({ ...订单一, commissionOfflineSettledById: 上级.id });
    expect(p.commissionOfflineSettledAt?.getTime()).toBe(批时.getTime());
    expect(await raw.entLegacyTransfer.findUniqueOrThrow({ where: { id: 申 } })).toMatchObject({ offlineMarked: true });
    const 志 = await raw.auditLog.findMany({ where: { entityId: id, action: "commission-offline" } });
    expect(志).toHaveLength(1);
    expect(志[0]).toMatchObject({ userId: 上级.id, userName: 上级.name });
    expect(志[0].detail).toContain(申);
    const 无 = await 建();
    await raw.entNotice.create({ data: { userId: 甲.id, kind: "提成", title: "补底价", body: "", dedupeKey: 补底价键(无) } });
    await 划(无, 订单一);
    expect(await raw.entNotice.count({ where: { dedupeKey: 补底价键(无), readAt: null } })).toBe(0);
  });

  it.each([["留存划转", true], ["对照组：没有标记", false]] as const)("2 之后补底价 / 确认结算 / 配比例（%s）", async (_名, 划转) => {
    const 进订单 = async (o: Record<string, unknown> = {}) => {
      if (!划转) return 建({ ...订单一, legacyAt: null, ...o });
      const id = await 建(o); await 划(id, 订单一); return id;
    };
    const 期 = async (id: string, 步: string) => expect(!!(await 提成(id))?.fixedAt, 步).toBe(!划转);
    const a = await 进订单();
    expect(await 以(甲, () => 存项目底价(甲, a, 100000))).toMatchObject({ ok: true, 固定了: !划转 });
    await 期(a, "补底价");
    const b = await 进订单(); await raw.entCommission.deleteMany({ where: { projectId: b } }); await 底价(b);
    await raw.project.update({ where: { id: b }, data: { settleAmount: 120000, settleCurrency: "CNY", settleStatus: "待确认" } });
    await 写能力开关("finance-mgmt", true);
    expect(await 以(管, () => 确认结算(管, b, { 结算金额: 120000, 币种: "CNY", 底价: 100000, 底价币种: "CNY" }, 批时))).toMatchObject({ ok: true, 变了: true, 固定了提成: !划转 });
    await 期(b, "确认结算");
    const c = await 进订单();
    await raw.project.update({ where: { id: c }, data: { settleAmount: 120000, settleCurrency: "CNY", settleStatus: "已确认", settleConfirmedAt: 批时 } });
    await 写能力开关("settle-pick", true);
    expect(await 以(管, () => 改按人提成比例({ [甲.id]: { 底价比例: null, 溢价比例: null, 口径: "结算金额", 结算金额比例: 5 } }))).toMatchObject({ ok: true });
    await 期(c, "配比例");
  });

  it("3 再划回商机：标记清掉、留日志；之后正常推进到订单照常固定", async () => {
    const id = await 建(); await 底价(id);
    await 划(id, 订单一);
    await 划(id, 商机末, undefined, 北京日(6, 16));
    expect(await 读(id)).toMatchObject({ ...商机末, commissionOfflineSettledAt: null, commissionOfflineSettledById: null });
    expect(await raw.auditLog.count({ where: { entityId: id, action: "commission-offline-undo" } })).toBe(1);
    expect(await 以(甲, () => 改节点(甲, id, 订单一, undefined, { 签约日期: 日串(6, 2) }))).toMatchObject({ ok: true });
    expect((await 提成(id))?.fixedAt).not.toBeNull();
  });

  it("3a 待判定的不动：划到订单、在订单里换进程都不盖成线下结清，也不固定", async () => {
    const id = await 建({ commissionOfflinePendingAt: 北京日(1, 2) }); await 底价(id);
    await 划(id, 订单一);
    await 划(id, 订单二, undefined, 北京日(6, 16));
    const p = await 读(id);
    expect(p.commissionOfflinePendingAt?.getTime()).toBe(北京日(1, 2).getTime());
    expect(p.commissionOfflineSettledAt).toBeNull();
    expect((await 提成(id))?.fixedAt).toBeNull();
  });

  it("3b / 4 管理员手工打的标记，划出订单不清（一直是手工的；划转打过、撤销后又手工重打的）", async () => {
    const 手 = await 建({ ...订单一, commissionOfflineSettledAt: 北京日(3, 1), commissionOfflineSettledById: 管.id });
    await 划(手, 商机末);
    expect((await 读(手)).commissionOfflineSettledAt?.getTime()).toBe(北京日(3, 1).getTime());
    const 重 = await 建(); await 划(重, 订单一);
    await 以(管, () => 标提成已线下结清(管, 重, false, 北京日(6, 16)));
    await 以(管, () => 标提成已线下结清(管, 重, true, 北京日(6, 17)));
    await 划(重, 商机末, undefined, 北京日(6, 18));
    expect(await 读(重)).toMatchObject({ commissionOfflineSettledById: 管.id });
    expect((await 读(重)).commissionOfflineSettledAt?.getTime()).toBe(北京日(6, 17).getTime());
  });

  it("订单内换进程、从异常状态划回进程：没固定的打标记不固定；已固定的一分不动、不打标记", async () => {
    const 换 = await 建(订单一); await 底价(换); await 划(换, 订单二);
    expect((await 读(换)).commissionOfflineSettledAt).not.toBeNull();
    const 异 = await 建({ ...订单一, result: "异常状态", closedAt: 北京日(2, 1) }); await 底价(异); await 划(异, 订单一);
    expect(await 读(异)).toMatchObject({ result: null, closedAt: null });
    expect((await 提成(异))?.fixedAt).toBeNull();
    const 固 = await 建(订单一);
    await raw.entCommission.create({ data: { projectId: 固, basePrice: 1, fixedAt: 北京日(3, 1), fixedTotal: 777 } });
    await 划(固, 订单二);
    expect((await 读(固)).commissionOfflineSettledAt).toBeNull();
    expect(await 提成(固)).toMatchObject({ fixedTotal: 777 });
  });

  it("正常推进到订单、提成还没固定的，只在订单内划转不打标记，之后补底价照常固定；划错划出再划回订单也不打", async () => {
    const 推 = async () => { const id = await 建(); expect(await 以(甲, () => 改节点(甲, id, 订单一, undefined, { 签约日期: 日串(6, 2) }))).toMatchObject({ ok: true }); return id; };
    const 内 = await 推(); await 划(内, 订单二);
    expect((await 读(内)).commissionOfflineSettledAt).toBeNull();
    expect(await 以(甲, () => 存项目底价(甲, 内, 100000))).toMatchObject({ ok: true, 固定了: true });
    const 回 = await 推(); await 划(回, 商机末); await 划(回, 订单一, 日串(6, 2), 北京日(6, 16));
    expect((await 读(回)).commissionOfflineSettledAt).toBeNull();
  });

  it("5 已固定提成 / 结算已确认：申请划出订单被拒；申请后才固定 / 确认的，批准时也拒，钱一分不动", async () => {
    const 固 = (id: string) => raw.entCommission.create({ data: { projectId: id, basePrice: 1, fixedAt: 北京日(3, 1), fixedTotal: 777 } });
    const 确 = (id: string) => raw.project.update({ where: { id }, data: { settleAmount: 9, settleCurrency: "CNY", settleStatus: "已确认", settleConfirmedAt: 北京日(3, 1) } });
    for (const 动 of [固, 确]) {
      const 先 = await 建(订单一); await 动(先);
      expect(await 申请(先, 商机末)).toMatchObject({ ok: false, error: expect.stringContaining("不能划出订单，请找系统管理员") });
      const 后 = await 建(订单一); const r = await 申请(后, 商机末) as { id: string }; await 动(后);
      expect(await 批(r.id)).toMatchObject({ ok: false, error: expect.stringContaining("不能划出订单") });
      expect(await 读(后)).toMatchObject(订单一);
      if (动 === 固) expect(await 提成(后)).toMatchObject({ fixedTotal: 777 });
      else expect(await 读(后)).toMatchObject({ settleStatus: "已确认" });
    }
  });
});

describe("3c 签约日期和业绩", () => {
  async function 四处(月: number) {
    const b = await getBusiness();
    const 入参 = { from: 日串(月, 1), to: 日串(月, 28) };
    const 单 = await 以(管, () => runQuery({ metric: "contract_count", groupBy: null, ...入参 }, b));
    const 段 = await 以(管, () => 项目一段(北京日(月, 1), new Date(北京日(月 + 1, 1).getTime() - 1), "month", "CNY"));
    const 卡 = await 以(管, () => prisma.project.count({ where: 首页卡条件("month-won", {} as never, {} as never, 北京日(月, 15)) }));
    return [单[0]?.value ?? 0, 段.合计.转订单, 卡];
  }
  const 没填 = () => 以(管, () => prisma.project.count({ where: 未填签约日期条件 }));

  it("从商机划：填了落上月，不填落批准那月；从线索划：填了落上月，不填进「还没填签约日期」；划回商机后都不数", async () => {
    const 各: [位, string | undefined, number[], number[], number][] = [
      [商机末, 日串(5, 20), [1, 1, 1], [0, 0, 0], 0],
      [商机末, undefined, [0, 0, 0], [1, 1, 1], 0],
      [线索一, 日串(5, 20), [1, 1, 1], [0, 0, 0], 0],
      [线索一, undefined, [0, 0, 0], [0, 0, 0], 1],
    ];
    for (const [从, 签, 五, 六, 待填] of 各) {
      const id = await 建(从);
      await 划(id, 订单一, 签);
      expect([await 四处(5), await 四处(6), await 没填()], `${从.phase} ${签 ?? "不填"}`).toEqual([五, 六, 待填]);
      await 划(id, 商机末, undefined, 北京日(6, 20));
      expect([await 四处(5), await 四处(6), await 没填()], `${从.phase} ${签 ?? "不填"} 划回`).toEqual([[0, 0, 0], [0, 0, 0], 0]);
      expect(await 以(管, () => 数没填签约两类(管, {}))).toMatchObject({ 暂按: 0 });
      const 全 = await 以(管, async () => runQuery({ metric: "contract_count", groupBy: null } as never, await getBusiness())); // 不带时间段那条路也不数
      expect(全[0]?.value ?? 0).toBe(0);
    }
  });
  it("跨月两次划到订单：第二次不填签约日期申请被拒，填了两条留痕只算一单、金额只算一次；申请后清掉日期的，批准作废", async () => {
    const 七 = 北京日(7, 5);
    const id = await 建();
    await 划(id, 订单一); await 划(id, 商机末, undefined, 北京日(6, 20));
    expect(await 以(甲, async () => 读划转状态(甲, await 权限组织(), await 读(id), 字典, 七))).toMatchObject({ 要问签约日期: true, 必填签约日期: true });
    for (const 从 of [商机末, 线索一]) {
      await raw.project.update({ where: { id }, data: 从 });
      expect(await 申请(id, 订单一, undefined, 七), 从.phase).toMatchObject({ ok: false, error: expect.stringContaining("签约日期") });
    }
    await raw.project.update({ where: { id }, data: 商机末 });
    await 划(id, 订单一, 日串(6, 2), 七);
    expect(await raw.projectNodeLog.count({ where: { projectId: id, fromPhase: "商机", toPhase: "订单" } })).toBe(2);
    expect([await 四处(6), await 四处(7)]).toEqual([[1, 1, 1], [0, 0, 0]]);
    const 额 = async (月: number) => (await 以(管, async () => runQuery({ metric: "contract_amount", groupBy: null, from: 日串(月, 1), to: 日串(月, 28) }, await getBusiness()))).reduce((n, x) => n + x.value, 0);
    expect([await 额(6), await 额(7)]).toEqual([120000, 0]);
    // 申请时项目上有日期、批准前被清掉
    const 清 = await 建(); await 划(清, 订单一); await 划(清, 商机末, undefined, 北京日(6, 20));
    await raw.project.update({ where: { id: 清 }, data: { signDate: 北京日(6, 2) } });
    const r = await 申请(清, 订单一, undefined, 七) as { id: string };
    await raw.project.update({ where: { id: 清 }, data: { signDate: null } });
    expect(await 批(r.id, 七)).toMatchObject({ ok: false, error: expect.stringContaining("签约日期") });
    expect(await 读(清)).toMatchObject(商机末);
  });
  it("划出订单清签约日期、原值进留痕：正常再成交要重填；申请划回订单不填被拒，填了用填的；撤回还没批的申请不动", async () => {
    const 出 = async () => { const id = await 建({ ...订单一, signDate: 北京日(4, 1) }); await 划(id, 商机末); return id; };
    const 撤 = await 建({ ...订单一, signDate: 北京日(4, 1) });
    const r = await 申请(撤, 商机末) as { id: string };
    expect(await 以(甲, () => 撤回划转(甲, r.id, 批时))).toMatchObject({ ok: true });
    expect((await 读(撤)).signDate?.getTime()).toBe(北京日(4, 1).getTime());
    const 推 = await 出();
    expect((await 读(推)).signDate).toBeNull();
    expect((await raw.projectNodeLog.findFirstOrThrow({ where: { projectId: 推 } })).reason).toContain(`原签约日期：${日串(4, 1)}`);
    expect(await 以(甲, () => 改节点(甲, 推, 订单一))).toMatchObject({ ok: false, error: expect.stringContaining("签约日期") });
    expect(await 以(甲, () => 改节点(甲, 推, 订单一, undefined, { 签约日期: 日串(6, 2) }))).toMatchObject({ ok: true });
    expect((await 读(推)).signDate?.getTime()).toBe(北京日(6, 2).getTime());
    const 还 = await 出(); await 划(还, 线索一, undefined, 北京日(6, 16));
    expect(await 以(甲, async () => 读划转状态(甲, await 权限组织(), await 读(还), 字典, 批时))).toMatchObject({ 原签约日期: 北京日(4, 1), 必填签约日期: true });
    expect(await 申请(还, 订单一, undefined, 北京日(6, 17))).toMatchObject({ ok: false, error: expect.stringContaining(日串(4, 1)) });
    await 划(还, 订单一, 日串(4, 1), 北京日(6, 17));
    expect((await 读(还)).signDate?.getTime()).toBe(北京日(4, 1).getTime());
    const 新 = await 出(); await 划(新, 订单一, 日串(5, 20), 北京日(6, 17));
    expect((await 读(新)).signDate?.getTime()).toBe(北京日(5, 20).getTime());
    // 订单里换进程不动签约日期
    await 划(新, 订单二, undefined, 北京日(6, 18));
    expect((await 读(新)).signDate?.getTime()).toBe(北京日(5, 20).getTime());
  });
  it("以前进过订单的再划到订单：不填被拒、提示带原签约日期；填原日期落原月份，填新日期落新月份，业绩各只算一单；库里那条没日期的批准时作废", async () => {
    const 七 = 北京日(7, 5);
    const 来路: [string, () => Promise<string>][] = [
      ["系统里推进过", async () => { const id = await 建(); expect(await 以(甲, () => 改节点(甲, id, 订单一, undefined, { 签约日期: 日串(5, 20) }))).toMatchObject({ ok: true }); return id; }],
      ["搬来就在订单", () => 建({ ...订单一, signDate: 北京日(5, 20) })],
      ["从线索划到过订单", async () => { const id = await 建(线索一); await 划(id, 订单一, 日串(5, 20)); return id; }],
    ];
    for (const [名, 造] of 来路) for (const 从 of [商机末, 线索一]) for (const [签, 五, 七月] of [[日串(5, 20), 1, 0], [日串(7, 2), 0, 1]] as const) {
      const 注 = `${名} 从${从.phase} 填${签}`;
      const id = await 造();
      await 划(id, 从, undefined, 北京日(6, 20));
      expect(await 以(甲, async () => 读划转状态(甲, await 权限组织(), await 读(id), 字典, 七)), 注).toMatchObject({ 必填签约日期: true, 原签约日期: 北京日(5, 20) });
      for (const 空 of [undefined, " "]) expect(await 申请(id, 订单一, 空, 七), 注).toMatchObject({ ok: false, error: expect.stringContaining(`原签约日期 ${日串(5, 20)}`) });
      expect(await raw.entLegacyTransfer.count({ where: { projectId: id, status: "待审核" } }), 注).toBe(0);
      const r = await 申请(id, 订单一, 签, 七) as { id: string };
      await raw.entLegacyTransfer.update({ where: { id: r.id }, data: { signDate: null } });
      expect(await 批(r.id, 七), 注).toMatchObject({ ok: false, error: expect.stringContaining("签约日期") });
      expect(await 读(id), 注).toMatchObject({ ...从, signDate: null });
      await 划(id, 订单一, 签, 七);
      expect([await 四处(5), await 四处(6), await 四处(7)], 注).toEqual([[五, 五, 五], [0, 0, 0], [七月, 七月, 七月]]);
      await raw.project.update({ where: { id }, data: { deletedAt: 七 } }); // 不带进下一轮的数
    }
  });
  it("第一次划到订单的签约日期照旧选填；以前进过订单但没有原日期的也必填，提示不带日期", async () => {
    const 新 = await 建();
    expect(await 以(甲, async () => 读划转状态(甲, await 权限组织(), await 读(新), 字典, 批时))).toMatchObject({ 必填签约日期: false, 原签约日期: null });
    expect(await 申请(新, 订单一)).toMatchObject({ ok: true });
    const 无 = await 建(订单一); await 划(无, 线索一);
    expect(await 以(甲, async () => 读划转状态(甲, await 权限组织(), await 读(无), 字典, 批时))).toMatchObject({ 必填签约日期: true, 原签约日期: null });
    const r = await 申请(无, 订单一) as { ok: boolean; error: string };
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("签约日期") });
    expect(r.error).not.toContain("原签约日期");
  });
  it("复盘口径层：给了现阶段、已不在订单的不算转订单；没给照旧", () => {
    const l = { projectId: "a", fromPhase: "商机", toPhase: "订单", at: T0, ownerId: "x" };
    expect(留痕转化数([{ ...l, 现阶段: "商机" }, { ...l, projectId: "b", 现阶段: "订单" }, { ...l, projectId: "c" }]).转订单).toBe(2);
    expect(一段合计([], [{ ...l, 现阶段: "商机" }, { ...l, projectId: "b", 现阶段: "订单" }], [], "CNY", false).转订单).toBe(1);
  });
  it("未来日期 / 格式不对拒；项目上已有的不改；不是划到订单的不收", async () => {
    const id = await 建();
    expect(await 申请(id, 订单一, 日串(6, 16))).toMatchObject({ ok: false, error: expect.stringContaining("未来") });
    expect(await 申请(id, 订单一, "上个月")).toMatchObject({ ok: false });
    const 有 = await 建({ signDate: 北京日(4, 1) }); await 划(有, 订单一, 日串(5, 20));
    expect((await 读(有)).signDate?.getTime()).toBe(北京日(4, 1).getTime());
    const 线 = await 建(线索一); await 划(线, 商机末, 日串(5, 20));
    expect((await 读(线)).signDate).toBeNull();
  });
});

describe("收口联动", () => {
  it("6 导入项目划到订单仍算导入来的；普通推进、理由为空的老留痕、备注冒充前缀的都算推进过", async () => {
    const 造 = async () => { const id = await 建({ source: null }); await raw.projectNodeLog.create({ data: { projectId: id, userId: 甲.id, kind: "node", fromPhase: null, toPhase: "订单", toNode: 订单一.node, at: 北京日(1, 1) } }); return id; };
    const 划的 = await 造(); await 划(划的, 订单一, 日串(6, 2));
    const 判 = async (id: string) => { const 单 = await 是导入项目(raw, { id }); expect((await 导入项目ids(raw, [{ id }])).has(id)).toBe(单); return 单; };
    expect(await 判(划的)).toBe(true);
    // 划完点「完成节点」：不要求补必填；同样是导入的、但在系统里正常推进到订单的，照旧要求
    await setSetting("orgRules", { ...默认组织规则, 节点推进: { 开: true, 必填: { [订单一.node]: ["备货状态"] }, 生效于: null, 范围: "全部" } });
    invalidateSettingsCache();
    const 推的 = await 造(); await raw.project.update({ where: { id: 推的 }, data: 订单一 });
    await raw.projectNodeLog.create({ data: { projectId: 推的, userId: 甲.id, kind: "node", fromPhase: "商机", fromNode: 商机末.node, toPhase: "订单", toNode: 订单一.node, at: 北京日(2, 1) } });
    expect(await 以(甲, () => 改节点(甲, 推的, 订单二))).toMatchObject({ ok: false, error: expect.stringContaining("备货状态") });
    expect(await 以(甲, () => 改节点(甲, 划的, 订单二))).toMatchObject({ ok: true });
    const 留 = async (reason: string | null, toResult: string | null = null) => { const id = await 造(); await raw.projectNodeLog.create({ data: { projectId: id, userId: 甲.id, kind: "node", fromPhase: "商机", fromNode: 商机末.node, toPhase: "订单", toNode: 订单一.node, toResult, reason, at: 北京日(2, 1) } }); return id; };
    expect(await 判(await 留(null))).toBe(false);
    expect(await 判(await 留("原下一步：历史留存划转：约下周"))).toBe(false);
    expect(await 判(await 留("历史留存划转：冒充的备注", "异常状态"))).toBe(false);
  });
  it("7 外币项目划到订单不登记赢单汇率；对照组平常推进会登记", async () => {
    await 写能力开关("finance-mgmt", true); await 写能力开关("payment-fx", true);
    const 外 = { contractAmount: 1000, contractCurrency: "USD" };
    const 划的 = await 建(外); await 划(划的, 订单一);
    expect(await raw.entProjectFx.count({ where: { projectId: 划的 } })).toBe(0);
    const 推的 = await 建(外);
    expect(await 以(管, () => 改节点(管, 推的, 订单一, undefined, { 签约日期: 日串(6, 2) }))).toMatchObject({ ok: true });
    expect(await raw.entProjectFx.count({ where: { projectId: 推的 } })).toBe(1);
  });
  it("8 30 天内有点评，划转不提醒点评人；对照组平常推进提醒", async () => {
    const 点评 = (projectId: string, createdAt: Date) => raw.entCoachTopic.create({ data: { projectId, node: 商机末.node, title: "点评", body: "建议", authorId: 管.id, createdAt } });
    const 条 = () => raw.entNotice.count({ where: { userId: 管.id, kind: 点评进展种类 } });
    const a = await 建(); await 点评(a, 北京日(6, 10)); await 划(a, 订单一);
    expect(await 条()).toBe(0);
    const b = await 建(); await 点评(b, 北京日(6, 10));
    vi.useFakeTimers({ toFake: ["Date"], now: 批时 }); // 改节点取当下时刻：只固定 Date
    try { await 以(甲, () => 改节点(甲, b, 订单一, undefined, { 签约日期: 日串(6, 2) })); } finally { vi.useRealTimers(); }
    expect(await 条()).toBe(1);
  });
  it("9 / 10 清下一步、原文进留痕；必填全空跨阶段往回划都成功，留存标记不变", async () => {
    const id = await 建({ nextStepText: "约客户看样", nextStepAt: 北京日(6, 20, 9), amount: 0 });
    await 划(id, 线索一);
    expect(await 读(id)).toMatchObject({ ...线索一, nextStepText: null, nextStepAt: null, legacyAt: 北京日(1, 1) });
    const 痕 = await raw.projectNodeLog.findFirstOrThrow({ where: { projectId: id } });
    expect(痕.reason).toMatch(/^历史留存划转：/);
    expect(痕.reason).toContain("原下一步：约客户看样");
    await 划(id, 订单二, undefined, 北京日(6, 16));
    expect(await 读(id)).toMatchObject({ ...订单二, legacyAt: 北京日(1, 1) });
  });
});

describe("拦截和并发", () => {
  it("11 同一人并发申请两次只有一条待审核；库里唯一索引挡住第二条，处理过的不限", async () => {
    const id = await 建();
    const 们 = await Promise.all([申请(id, 订单一), 申请(id, 订单一)]);
    expect(们.filter((r) => r.ok)).toHaveLength(1);
    expect(们.find((r) => !r.ok)).toMatchObject({ error: expect.stringContaining("审核中") });
    const 行 = { projectId: id, customerId: 客户, byUserId: 甲.id, fromPhase: "商机", fromNode: "x", toPhase: "订单", toNode: "y", reason: "x" };
    await expect(raw.entLegacyTransfer.create({ data: 行 })).rejects.toThrow();
    for (let i = 0; i < 2; i++) await raw.entLegacyTransfer.create({ data: { ...行, status: "已撤回" } });
  });
  it("12 批准时负责人刚推进过：作废，项目留在推进后的位置，没打标记", async () => {
    const id = await 建(); const r = await 申请(id, 订单二) as { id: string };
    await 以(甲, () => 改节点(甲, id, 订单一, undefined, { 签约日期: 日串(6, 2) }));
    expect(await 批(r.id)).toMatchObject({ ok: false, error: expect.stringContaining("改过") });
    expect(await 读(id)).toMatchObject({ ...订单一, commissionOfflineSettledAt: null });
    expect(await raw.entLegacyTransfer.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({ status: "已作废" });
  });
  it("12 两位审核人同时批：只成一次，留痕一条、标记日志一条", async () => {
    const id = await 建(); const r = await 申请(id, 订单一) as { id: string };
    const 们 = await Promise.all([批(r.id), 以(管, async () => 批准划转(管, await 权限组织(), r.id, 字典, false, 北京日(6, 15, 12)))]);
    expect(们.filter((x) => x.ok)).toHaveLength(1);
    expect(们.find((x) => !x.ok)).toMatchObject({ error: expect.stringContaining("刚被处理") });
    expect(await raw.projectNodeLog.count({ where: { projectId: id } })).toBe(1);
    expect(await raw.auditLog.count({ where: { entityId: id, action: "commission-offline" } })).toBe(1);
  });
  it("13 / 3d 待分配、等复核、复核判死、客户交接中、已并走、客户在公海：申请拒；申请后才这样的批准也拒", async () => {
    const 流失 = { result: "线索流失", ...线索一 };
    const 各: [string, RegExp, Record<string, unknown>, (id: string) => Promise<unknown>][] = [
      ["待分配", /待分配|等分配/, {}, (id) => raw.project.update({ where: { id }, data: { awaitAssignAt: 北京日(6, 1) } })],
      ["等复核", /复核/, 线索一, (id) => raw.entLeadVerify.create({ data: { projectId: id, pending: "市场复核" } })],
      ["判死", /终局/, 流失, async (id) => { await raw.entLeadVerify.create({ data: { projectId: id, finalResult: "无效线索" } }); await raw.entLeadVerifyLog.create({ data: { projectId: id, step: "市场复核", verdict: "无效", userId: 管.id } }); }],
      ["并走", /已并入/, 流失, (id) => raw.entCustomerMerge.create({ data: { kind: "项目", fromId: id, intoId: "别的项目", fromName: "编造", detail: "{}", byUserId: 管.id, at: 北京日(6, 10), status: "已合并" } as never })],
      ["客户在公海", /公海/, 流失, () => raw.customerPool.create({ data: { customerId: 客户 } as never })],
      ["交接中", /交接/, {}, () => raw.entHandover.create({ data: { kind: "转让", fromUserId: 甲.id, toUserId: 乙.id, byUserId: 甲.id, customerIds: JSON.stringify([客户]) } })],
    ];
    for (const [名, 话, o, 动] of 各) {
      const 清 = async () => { await raw.customerPool.deleteMany(); await raw.entHandover.deleteMany(); };
      const 先 = await 建(o); await 动(先);
      expect(await 申请(先, 订单一), 名).toMatchObject({ ok: false, error: expect.stringMatching(话) });
      await 清();
      const 后 = await 建(o); const r = await 申请(后, 订单一) as { ok: boolean; id: string };
      expect(r, 名).toMatchObject({ ok: true });
      await 动(后);
      expect(await 批(r.id), 名).toMatchObject({ ok: false, error: expect.stringMatching(话) });
      expect(await raw.projectNodeLog.count({ where: { projectId: 后 } }), 名).toBe(0);
      await 清();
    }
  });
  it("隐藏潜客培育打开时不许划进潜客培育；申请后才打开的，批准时作废；关着照旧", async () => {
    const 培育: 位 = { phase: "线索", node: 字典.节点们.线索.find((n) => n.includes("潜客培育"))! };
    const 设 = async (开: boolean) => { await setSetting("orgRules", { ...默认组织规则, 阶段: { ...默认组织规则.阶段, 隐藏潜客培育: 开 } }); invalidateSettingsCache(); };
    const id = await 建(), 后 = await 建();
    const r = await 申请(后, 培育) as { ok: boolean; id: string };
    expect(r.ok).toBe(true);
    await 设(true);
    expect(await 申请(id, 培育)).toMatchObject({ ok: false, error: expect.stringContaining("隐藏潜客培育") });
    expect(await 批(r.id)).toMatchObject({ ok: false, error: expect.stringContaining("隐藏潜客培育") });
    expect(await 读(后)).toMatchObject(商机末);
    await 设(false);
    await 划(id, 培育);
  });
  it("14 动作入口：以他人视图操作拒；负责人申请、上级批准走通，日志写从哪到哪、打没打标记", async () => {
    const id = await 建();
    罐.视图 = true;
    await 以(甲, () => 申请划转(id, 订单一, "理由")).then((r) => expect(r.ok).toBe(false), (e) => expect(String(e)).toMatch(/只读|视角|视图/));
    罐.视图 = false;
    expect(await raw.entLegacyTransfer.count()).toBe(0);
    expect(await 以(甲, () => 申请划转(id, 订单一, "理由", 日串(5, 20)))).toEqual({ ok: true });
    const 行 = await raw.entLegacyTransfer.findFirstOrThrow();
    expect(await 以(乙, () => 批准划转申请(行.id))).toMatchObject({ ok: false });
    expect(await 以(上级, () => 批准划转申请(行.id))).toEqual({ ok: true });
    const 志 = await raw.auditLog.findFirstOrThrow({ where: { action: "legacy-transfer-approve" } });
    expect(志.entityId).toBe(id);
    expect(志.summary).toContain(`${商机末.phase}·${商机末.node}`);
    expect(志.summary).toContain(`${订单一.phase}·${订单一.node}`);
    expect(志.summary).toContain("提成已线下结清");
  });
  it("页面要的状态：没标记的没有入口；待审核时不能再申请、申请人能撤回；提成定了的只提示不能划出订单；审核页带项目名和申请人", async () => {
    const 态 = async (u: 人, id: string) => 以(u, async () => 读划转状态(u, await 权限组织(), await 读(id), 字典, T0));
    expect(await 态(甲, await 建({ legacyAt: null }))).toBeNull();
    const id = await 建();
    expect(await 态(甲, id)).toMatchObject({ 能申请: true, 不能的原因: null, 要问签约日期: true, 待审核: null });
    expect(await 态(上级, id)).toMatchObject({ 能申请: false, 不能的原因: expect.stringContaining("负责人") });
    await 申请(id, 订单一);
    expect(await 态(甲, id)).toMatchObject({ 能申请: false, 待审核: { 到: `订单·${订单一.node}`, 能撤回: true } });
    expect(await 以(上级, async () => 待我审的划转(上级, (await 权限组织())!, 字典, T0))).toMatchObject([{ 项目名: "编造留存项目", 申请人: 甲.name, 从: `商机·${商机末.node}` }]);
    const 定 = await 建({ ...订单一, settleStatus: "已确认" });
    expect(await 态(甲, 定)).toMatchObject({ 能申请: true, 不能划出订单: expect.stringContaining("系统管理员") });
  });
  it("没填签约日期的那句话和业绩落月一致：从商机算进确认那个月，从线索先不算；填了、项目上已有日期的给日期；划到商机不提", async () => {
    const 看 = async (id: string) => {
      const 列 = (await 以(上级, async () => 待我审的划转(上级, (await 权限组织())!, 字典, T0))).find((r) => r.projectId === id)!;
      const 页 = (await 以(上级, async () => 读划转状态(上级, await 权限组织(), await 读(id), 字典, T0)))!.待审核!;
      expect([页.签约日期, 页.签约提示]).toEqual([列.签约日期, 列.签约提示]);
      return [列.签约日期 && beijingDay(列.签约日期), 列.签约提示];
    };
    for (const [从, 句] of [[商机末, "不填就算进确认那个月"], [线索一, "不填就先不算业绩，补上签约日期才算"]] as const) {
      const id = await 建(从);
      expect(await 以(甲, async () => 读划转状态(甲, await 权限组织(), await 读(id), 字典, T0))).toMatchObject({ 必填签约日期: false, 不填签约话: 句 });
      await 申请(id, 订单一);
      expect(await 看(id)).toEqual([null, `没填签约日期，${句}`]);
    }
    const 填 = await 建(); await 申请(填, 订单一, 日串(5, 20));
    expect(await 看(填)).toEqual([日串(5, 20), null]);
    const 有 = await 建({ signDate: 北京日(5, 20) }); await 申请(有, 订单一);
    expect(await 看(有)).toEqual([日串(5, 20), null]);
    const 内 = await 建(订单一); await 申请(内, 订单二);
    expect(await 看(内)).toEqual([null, "没填签约日期"]);
    const 商 = await 建(线索一); await 申请(商, 商机末);
    expect(await 看(商)).toEqual([null, null]);
    const 过 = await 建(); await 划(过, 订单一); await 划(过, 商机末, undefined, 北京日(6, 20));
    expect(await 以(甲, async () => 读划转状态(甲, await 权限组织(), await 读(过), 字典, T0))).toMatchObject({ 必填签约日期: true, 不填签约话: null });
  });
  it("界面要的几样：谁是负责人、谁能审、能选哪些、没人审得了时那句话", async () => {
    const 态 = async (u: 人, id: string) => (await 以(u, async () => 读划转状态(u, await 权限组织(), await 读(id), 字典, T0)))!;
    const id = await 建();
    const 前 = await 态(甲, id);
    expect(前).toMatchObject({ 是负责人: true, 没人可审: null });
    expect(前.可选.map((x) => x.阶段)).toEqual(["线索", "商机", "订单"]);
    expect(前.可选.find((x) => x.阶段 === "商机")!.进程们).not.toContain(商机末.node); // 现在停的这一步不给选
    await 申请(id, 订单一, 日串(6, 1));
    for (const [u, 负责, 审, 撤] of [[甲, true, false, true], [上级, false, true, false], [乙, false, false, false]] as const)
      expect(await 态(u, id), u.name).toMatchObject({ 是负责人: 负责, 能申请: false, 待审核: { 申请人: 甲.name, 能审: 审, 能撤回: 撤 } });
    const 定 = await 建({ ...订单一, settleStatus: "已确认" });
    expect((await 态(甲, 定)).可选.map((x) => x.阶段)).toEqual(["订单"]);
    await raw.entMember.updateMany({ where: { userId: 甲.id }, data: { managerId: null } });
    await raw.entMember.deleteMany({ where: { userId: { in: [管.id, 上级.id] } } });
    await raw.user.updateMany({ where: { id: { in: [管.id, 上级.id] } }, data: { role: "SALES" } });
    忘掉企业版范围();
    expect((await 态(甲, await 建())).没人可审).toContain("请联系系统管理员");
  });
  it("标记只能由脚本打：src 里没有任何地方写 legacyAt（界面、导入、接口都打不上）", () => {
    const 根 = path.resolve(__dirname, "..", "src");
    const 们 = (fs.readdirSync(根, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !f.startsWith("generated"));
    const 提到 = 们.filter((f) => fs.readFileSync(path.join(根, f), "utf8").includes("legacyAt")).map((f) => f.replaceAll("\\", "/"));
    expect(提到).toEqual(["lib/enterprise/legacy-transfer.ts"]);
    expect(fs.readFileSync(path.join(根, 提到[0]), "utf8")).not.toMatch(/legacyAt\s*:(?! Date \| null)/); // 只有类型标注，没有写入
  });
});
