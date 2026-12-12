/**
 * 金额第一刀·历史迁移（1212A-67E，src/lib/project/settle-history.ts、settle-history-run.ts、scripts/ent-settle-history.ts）：
 *   只数不写；期望数缺 / 不符就停（什么都不写、不落名单）；范围（阶段、已删、金额 0、已有结算、历史成交・无合同排掉）；
 *   三档各对（已确认写确认时刻 = 写入那一刻、确认人空、来源历史迁移；待确认不写确认时刻；币种不同那一档待确认）；
 *   名单 600 权限、不覆盖；每个项目一条留痕；不碰提成（已固定的 2 类原样）；重跑 0 条；整批一个事务（一行已变整批回滚）；
 *   撤回（回到改前逐列一致）；财务改过 / 确认过 / 被撤销确认 / 迁移后固定了提成的跳过并分类；
 *   已确认的迁移行能被系统管理员撤销确认；补底价后提成按结算金额算。
 * 数据全是编的；时间一律用注入的固定时钟（基 + 分钟），不依赖今天。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, statSync, existsSync, readFileSync, rmSync, readFileSync as 读文件 } from "node:fs";
import os from "node:os";
import path from "node:path";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 填结算, 确认结算, 撤销确认结算 } from "@/lib/project/settle-write";
import { 上线前已固定不能撤话 } from "@/lib/project/settle-words";
import { 存项目底价 } from "@/lib/project/commission-db";
import { 历史成交无合同来源 } from "@/lib/project/system-created";
import { 订单展示金额含来源 } from "@/lib/project/order-amount";
import { 分档, 写入, 迁移动作, 迁移撤回动作, type 名单文件 } from "@/lib/project/settle-history";
import { 跑迁移, 跑撤回, 跑核对 } from "@/lib/project/settle-history-run";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 财务: 人;
const 基 = 1_950_000_000_000; // 固定的一个毫秒时刻（只当「基准」用，不代表哪一天）
const 时 = (分: number) => new Date(基 + 分 * 60_000);
const 写入时刻 = 时(10);
const 期全 = { 总: 5, 已确认: 2, 币种不同: 1, 待确认: 2 };

const 造人 = async (key: string, name: string, role: string, bizRole: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  if (bizRole) await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };

let 客户id = "", 销售id = "", 目录 = "";
const ids: Record<string, string> = {};
const 项 = async (键: string, extra: Record<string, unknown>) => {
  const p = await prisma.project.create({ data: { name: `编造项目${键}`, customerId: 客户id, ownerId: 销售id, creatorId: 销售id, phase: "订单", node: "生产备货", currency: "CNY", ...extra } });
  ids[键] = p.id;
  return p;
};
const 读 = (键: string) => prisma.project.findUniqueOrThrow({ where: { id: ids[键] } });
const 结算列 = { updatedAt: true, settleAmount: true, settleCurrency: true, settleStatus: true, settleSource: true, settleById: true, settleAt: true, settleConfirmedById: true, settleConfirmedAt: true, invoicedAmount: true } as const;
const 全库快照 = async () => JSON.stringify(await prisma.project.findMany({ orderBy: { id: "asc" } }));
const 名单路径 = () => path.join(目录, "改前名单.json");
const 写批 = (额外: Partial<Parameters<typeof 跑迁移>[0]> = {}) =>
  跑迁移({ 现在: 写入时刻, apply: true, 期望: 期全, 名单路径: 名单路径(), 批次: "t-batch", 依据: "E-1", 操作: { id: 管.id, name: 管.name }, ...额外 });
const 读名单 = () => JSON.parse(读文件(名单路径(), "utf8")) as 名单文件;
const 开 = async (on: boolean) => { await 写能力开关("finance-mgmt", on); };
const 原开票财务 = [...开票列表财务];
afterEach(() => { 开票列表财务.clear(); for (const id of 原开票财务) 开票列表财务.add(id); });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  目录 = mkdtempSync(path.join(os.tmpdir(), "settle-hist-"));
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  const 销 = await 造人("s1", "测试销售甲", "SALES", "sales");
  销售id = 销.id;
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售id } })).id;
  // 范围内 5 个：已确认 2（合同金额与预计不同、币种相同；一个合同币种小写）、币种不同 1、待确认 2（合同相同、没有合同金额）
  await 项("a1", { amount: 110000, contractAmount: 120000, contractCurrency: "CNY" });
  await 项("a2", { amount: 50000, contractAmount: 60000, contractCurrency: "cny" });
  await 项("d1", { amount: 80000, contractAmount: 100000, contractCurrency: "USD" });
  await 项("p1", { amount: 70000, contractAmount: 70000, contractCurrency: "CNY" });
  await 项("p2", { amount: 30000 });
  // 范围外：商机阶段、回收站、预计金额 0、已有结算状态、历史成交・无合同
  await 项("x-商机", { amount: 1000, phase: "商机", node: "方案敲定" });
  await 项("x-删", { amount: 1000, deletedAt: 时(-5) });
  await 项("x-零", { amount: 0 });
  await 项("x-已有", { amount: 1000, settleStatus: "待确认", settleAmount: 999, settleCurrency: "CNY", settleSource: "财务填" });
  await 项("x-老单", { amount: 5000, source: 历史成交无合同来源 });
  invalidateSettingsCache();
  忘掉企业版范围();
  await 开(true);
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); if (目录) rmSync(目录, { recursive: true, force: true }); });

describe("一、只数不写、期望数、范围、分档", () => {
  it("分档判断：纯函数（币种忽略大小写、合同币种空按项目币种算、金额按两位小数比）", () => {
    expect(分档({ amount: 1, currency: "CNY", contractAmount: null, contractCurrency: null })).toBe("待确认");
    expect(分档({ amount: 1, currency: "CNY", contractAmount: 1.001, contractCurrency: "USD" })).toBe("待确认");
    expect(分档({ amount: 1, currency: "CNY", contractAmount: 2, contractCurrency: "cny" })).toBe("已确认");
    expect(分档({ amount: 1, currency: "CNY", contractAmount: 2, contractCurrency: null })).toBe("已确认");
    expect(分档({ amount: 1, currency: "CNY", contractAmount: 2, contractCurrency: "" })).toBe("已确认");
    expect(分档({ amount: 1, currency: "CNY", contractAmount: 2, contractCurrency: "USD" })).toBe("待确认·币种不同");
  });

  it("默认只数不写：数对、分档对、排掉老单 1 条、已确认档合同减结算只报差；库一格不动、没有留痕、没落名单", async () => {
    const 前 = await 全库快照();
    const r = await 跑迁移({ 现在: 写入时刻 });
    expect(r.状态).toBe("只数");
    expect(r.数).toEqual({ 总: 5, 异常状态订单: 0, 档数: { 已确认: 2, "待确认·币种不同": 1, 待确认: 2 }, 排掉老单: 1, 已确认档合同减结算: 20000 });
    expect(await 全库快照()).toBe(前);
    expect(await prisma.auditLog.count({ where: { action: 迁移动作 } })).toBe(0);
    expect(existsSync(名单路径())).toBe(false);
  });

  it("给了 apply 但期望数缺 / 名单路径缺 / 批次缺：停，什么都不写", async () => {
    const 前 = await 全库快照();
    for (const 额外 of [{ 期望: undefined }, { 名单路径: undefined }, { 批次: undefined }, { 操作: undefined }] as const) {
      const r = await 写批(额外 as never);
      expect(r.状态).toBe("停");
    }
    expect(await 全库快照()).toBe(前);
    expect(existsSync(名单路径())).toBe(false);
  });

  it("期望数任何一项对不上：停，一行不写、不落名单、不留痕", async () => {
    const 前 = await 全库快照();
    for (const 错 of [{ ...期全, 总: 97 }, { ...期全, 已确认: 13 }, { ...期全, 币种不同: 0 }, { ...期全, 待确认: 83 }]) {
      const r = await 写批({ 期望: 错 });
      expect(r.状态).toBe("停");
      if (r.状态 === "停") expect(r.原因.join("\n")).toContain("期望");
    }
    expect(await 全库快照()).toBe(前);
    expect(await prisma.auditLog.count({ where: { action: 迁移动作 } })).toBe(0);
    expect(existsSync(名单路径())).toBe(false);
  });

  it("三档各对：已确认写确认时刻 = 写入那一刻、确认人空；待确认不写确认时刻；币种不同那档待确认；币种取项目币种", async () => {
    const r = await 写批();
    expect(r).toMatchObject({ 状态: "已写", 写了: 5, 回读不符: [] });
    for (const k of ["a1", "a2"]) {
      expect(await 读(k)).toMatchObject({ settleStatus: "已确认", settleSource: "历史迁移", settleById: null, settleConfirmedById: null, settleCurrency: "CNY" });
      expect((await 读(k)).settleConfirmedAt?.getTime()).toBe(写入时刻.getTime());
      expect((await 读(k)).settleAt?.getTime()).toBe(写入时刻.getTime());
    }
    expect((await 读("a1")).settleAmount).toBe(110000);
    expect((await 读("a2")).settleAmount).toBe(50000);
    for (const k of ["d1", "p1", "p2"]) {
      expect(await 读(k)).toMatchObject({ settleStatus: "待确认", settleSource: "历史迁移", settleById: null, settleConfirmedById: null, settleConfirmedAt: null, settleCurrency: "CNY" });
    }
    expect((await 读("d1")).settleAmount).toBe(80000);
    expect((await 读("p2")).settleAmount).toBe(30000);
    // 范围外的原样
    expect(await 读("x-商机")).toMatchObject({ settleStatus: null, settleAmount: null });
    expect(await 读("x-零")).toMatchObject({ settleStatus: null });
    expect(await 读("x-老单")).toMatchObject({ settleStatus: null });
    expect(await 读("x-已有")).toMatchObject({ settleStatus: "待确认", settleAmount: 999, settleSource: "财务填" });
    expect(await prisma.project.findFirst({ where: { id: ids["x-删"] }, select: { id: true } })).toBeNull(); // 回收站里的，默认读不到
  });

  it("名单：权限 600、改前各列齐、已存在不覆盖；每个项目一条「结算-迁移」留痕（含批次、依据、对应行）；不写提成表", async () => {
    await 写批();
    expect((statSync(名单路径()).mode & 0o777).toString(8)).toBe("600");
    const 单 = 读名单();
    expect(单.行).toHaveLength(5);
    expect(单.行.find((x) => x.id === ids.a1)).toMatchObject({ 档: "已确认", 改前: { settleAmount: null, settleStatus: null, settleSource: null, settleConfirmedAt: null } });
    expect(单.写入时刻).toBe(写入时刻.toISOString());
    const 痕 = await prisma.auditLog.findMany({ where: { action: 迁移动作 }, orderBy: { entityId: "asc" } });
    expect(痕).toHaveLength(5);
    expect(new Set(痕.map((x) => x.entityId))).toEqual(new Set([ids.a1, ids.a2, ids.d1, ids.p1, ids.p2]));
    expect(痕[0].summary).toContain("结算-迁移");
    expect(痕.every((x) => x.at.getTime() === 写入时刻.getTime() && x.userId === 管.id)).toBe(true);
    expect(JSON.parse(痕[0].detail!)).toMatchObject({ 批次: "t-batch", 依据: "E-1" });
    expect(await prisma.entCommission.count()).toBe(0);
    // 名单已存在：再写（期望给 0，因为已没有范围内的行）不会动它；用同一路径但仍有行的情形见下
    const 重 = await 写批({ 期望: { 总: 0, 已确认: 0, 币种不同: 0, 待确认: 0 } });
    expect(重).toMatchObject({ 状态: "已写", 写了: 0 });
    expect(读名单().行).toHaveLength(5);
  });

  it("名单路径已存在、范围内还有行：停，不覆盖旧名单", async () => {
    await 写批();
    const 旧 = readFileSync(名单路径(), "utf8");
    await prisma.project.update({ where: { id: ids.p2 }, data: { settleStatus: null, settleAmount: null, settleSource: null, settleCurrency: null, settleAt: null } });
    const r = await 写批({ 期望: { 总: 1, 已确认: 0, 币种不同: 0, 待确认: 1 } });
    expect(r.状态).toBe("停");
    expect(readFileSync(名单路径(), "utf8")).toBe(旧);
  });

  it("重跑 0 条：只数 0；apply 带旧期望数停、带 0 写 0 条且不留新痕", async () => {
    await 写批();
    const 前 = await 全库快照();
    expect((await 跑迁移({ 现在: 时(20) })).数.总).toBe(0);
    expect((await 写批({ 现在: 时(20) })).状态).toBe("停");
    expect(await 写批({ 现在: 时(20), 期望: { 总: 0, 已确认: 0, 币种不同: 0, 待确认: 0 } })).toMatchObject({ 状态: "已写", 写了: 0 });
    expect(await 全库快照()).toBe(前);
    expect(await prisma.auditLog.count({ where: { action: 迁移动作 } })).toBe(5);
  });

  it("整批一个事务：写的当时有一行已变（别处刚填了结算）→ 整批回滚、一行不留、没有留痕", async () => {
    const 数 = await 跑迁移({ 现在: 写入时刻 });
    expect(数.状态).toBe("只数");
    // 造名单（走真流程的前半），然后在写之前让 p1 变掉
    const r = await 写批({ 名单路径: path.join(目录, "x.json") });
    expect(r.状态).toBe("已写");
    const 单 = JSON.parse(读文件(path.join(目录, "x.json"), "utf8")) as 名单文件;
    // 回到改前，再让最后一行（按名单顺序）先被别人填掉
    await prisma.project.updateMany({ where: { id: { in: 单.行.map((x) => x.id) } }, data: { settleAmount: null, settleCurrency: null, settleStatus: null, settleSource: null, settleAt: null, settleConfirmedAt: null } });
    await prisma.auditLog.deleteMany({ where: { action: 迁移动作 } });
    const 末 = 单.行[单.行.length - 1].id;
    await prisma.project.update({ where: { id: 末 }, data: { settleStatus: "待确认", settleAmount: 1, settleCurrency: "CNY", settleSource: "财务填" } });
    const 前 = await 全库快照();
    await expect(prisma.$transaction((tx) => 写入(tx, 单, { id: 管.id, name: 管.name }, 写入时刻, { 加前缀: (s) => s, 加详情: (d) => d }))).rejects.toThrow(/整批回滚/);
    expect(await 全库快照()).toBe(前);
    expect(await prisma.auditLog.count({ where: { action: 迁移动作 } })).toBe(0);
  });
});

describe("二、撤回", () => {
  it("撤回只数：可撤 5、没有跳过；写入撤回：结算各列回到改前逐列一致，留痕每项目一条撤回；再撤一遍 = 全部「已是改前」", async () => {
    const 改前 = await prisma.project.findMany({ where: { id: { in: [ids.a1, ids.a2, ids.d1, ids.p1, ids.p2] } }, select: { id: true, ...结算列 }, orderBy: { id: "asc" } });
    await 写批();
    const 只 = await 跑撤回({ 现在: 时(30), 名单路径: 名单路径() });
    expect(只).toMatchObject({ 状态: "只数", 可撤: 5, 跳过: {} });
    const r = await 跑撤回({ 现在: 时(30), 名单路径: 名单路径(), apply: true, 期望名单数: 5, 批次: "t-rev", 依据: "E-1", 操作: { id: 管.id, name: 管.name } });
    expect(r).toMatchObject({ 状态: "已撤", 撤了: 5 });
    const 后 = await prisma.project.findMany({ where: { id: { in: 改前.map((x) => x.id) } }, select: { id: true, ...结算列 }, orderBy: { id: "asc" } });
    expect(后).toEqual(改前);
    expect(await prisma.auditLog.count({ where: { action: 迁移撤回动作 } })).toBe(5);
    expect(await prisma.entCommission.count()).toBe(0);
    const 再 = await 跑撤回({ 现在: 时(31), 名单路径: 名单路径() });
    expect(再).toMatchObject({ 状态: "只数", 可撤: 0, 跳过: { 已是改前: 5 } });
    // 撤回后再迁移 = 重新数到 5
    expect((await 跑迁移({ 现在: 时(32) })).数.总).toBe(5);
  });

  it("财务改过的跳过并分类：财务重填（来源变成财务填）、财务确认、值被直接改、已开票金额被填、项目被删；其余照撤；不静默覆盖", async () => {
    await 写批();
    // d1：财务重填（待确认 → 来源变财务填）
    expect(await 以(财务, () => 填结算(财务, ids.d1, { 结算金额: 79000, 币种: "CNY" }, 时(15)))).toMatchObject({ ok: true });
    // p1：财务确认迁移来的待确认（来源仍是历史迁移，但状态变已确认）
    const p1 = await 读("p1");
    expect(await 以(财务, () => 确认结算(财务, ids.p1, { 结算金额: p1.settleAmount!, 币种: p1.settleCurrency!, 底价: null }, 时(16)))).toMatchObject({ ok: true, 变了: true });
    // p2：结算值被直接改（来源仍是历史迁移）
    await prisma.project.update({ where: { id: ids.p2 }, data: { settleAmount: 31000 } });
    // a2：已开票金额被填
    await prisma.project.update({ where: { id: ids.a2 }, data: { invoicedAmount: 100 } });
    // a1 不动
    const r = await 跑撤回({ 现在: 时(40), 名单路径: 名单路径(), apply: true, 期望名单数: 5, 批次: "t-rev", 依据: "E-1", 操作: { id: 管.id, name: 管.name } });
    expect(r.状态).toBe("已撤");
    if (r.状态 !== "已撤") return;
    expect(r.撤了).toBe(1);
    expect(r.跳过).toEqual({ 来源不是历史迁移: 1, 已被确认或确认被撤销: 1, 结算值被改过: 2 });
    expect(Object.fromEntries(r.跳过ids.map((s) => [s.id, s.原因]))).toEqual({
      [ids.d1]: "来源不是历史迁移", [ids.p1]: "已被确认或确认被撤销", [ids.p2]: "结算值被改过", [ids.a2]: "结算值被改过",
    });
    expect(await 读("a1")).toMatchObject({ settleStatus: null, settleAmount: null });
    expect(await 读("d1")).toMatchObject({ settleAmount: 79000, settleSource: "财务填", settleStatus: "待确认" });
    expect(await 读("p1")).toMatchObject({ settleStatus: "已确认" });
    expect(await 读("p2")).toMatchObject({ settleAmount: 31000 });
  });

  it("项目已不在（进回收站）：跳过并列出", async () => {
    await 写批();
    await prisma.project.update({ where: { id: ids.p2 }, data: { deletedAt: 时(12) } });
    const r = await 跑撤回({ 现在: 时(40), 名单路径: 名单路径() });
    expect(r).toMatchObject({ 状态: "只数", 可撤: 4, 跳过: { 项目已不在: 1 } });
  });

  it("名单文件坏了 / 不是迁移名单：停，不写", async () => {
    expect((await 跑撤回({ 现在: 时(1), 名单路径: path.join(目录, "没有.json") })).状态).toBe("停");
  });
});

describe("三、和结算写入、提成的衔接（67C）", () => {
  it("已确认的迁移行能被系统管理员撤销确认（没固定过提成）：回待确认、确认时刻清空；撤回再把它跳过（确认被撤销）", async () => {
    await 写批();
    const r = await 以(管, async () => 撤销确认结算(管, ids.a1, "迁移的金额要重核", (await 读("a1")).settleConfirmedAt!.getTime(), 时(20)));
    expect(r).toMatchObject({ ok: true, 状态: "待确认", 退回提成: 0 });
    expect(await 读("a1")).toMatchObject({ settleStatus: "待确认", settleConfirmedAt: null, settleSource: "历史迁移" });
    const 撤 = await 跑撤回({ 现在: 时(41), 名单路径: 名单路径() });
    expect(撤).toMatchObject({ 状态: "只数", 可撤: 4, 跳过: { 已被确认或确认被撤销: 1 } });
  });

  it("补底价后提成按结算金额算（不是合同金额）：财务补底价当场固定 fixedDeal = 结算金额；之后系统管理员撤销确认把这次固定的提成一起退回；撤回把它列为「迁移之后固定了提成」跳过", async () => {
    await 写批();
    const r = await 以(财务, () => 存项目底价(财务, ids.a1, 80000, 时(20)));
    expect(r.ok).toBe(true);
    const c = await prisma.entCommission.findUniqueOrThrow({ where: { projectId: ids.a1 } });
    expect(c.fixedAt).not.toBeNull();
    expect(c.fixedDeal).toBe(110000);
    expect(c.fixedDeal).not.toBe(120000);
    const p = await 读("a1");
    expect(订单展示金额含来源({ ...p, phase: "订单" }, true)).toMatchObject({ 数: 110000, 来源: "结算" });
    const 撤 = await 跑撤回({ 现在: 时(41), 名单路径: 名单路径() });
    expect(撤).toMatchObject({ 可撤: 4, 跳过: { 迁移之后固定了提成: 1 } });
    expect(撤.状态 === "只数" && 撤.跳过ids.find((s) => s.id === ids.a1)?.原因).toBe("迁移之后固定了提成");
    const 销 = await 以(管, async () => 撤销确认结算(管, ids.a1, "补错底价", (await 读("a1")).settleConfirmedAt!.getTime(), 时(25)));
    expect(销).toMatchObject({ ok: true, 退回提成: 1 });
    expect((await prisma.entCommission.findUniqueOrThrow({ where: { projectId: ids.a1 } })).fixedAt).toBeNull();
  });

  it("上线前已固定的提成原样：迁移不动它，迁移后的已确认行撤销确认被拒（走更正实际提成）；撤回时它不算「迁移之后固定」，照撤", async () => {
    // a1 在迁移前就固定了提成（固定时刻早于写入时刻）
    await prisma.entCommission.create({ data: { projectId: ids.a1, basePrice: 80000, basePriceCurrency: "CNY", fixedAt: 时(-60), fixedDeal: 120000, fixedBase: 80000, fixedRateBase: 0.1, fixedRatePremium: 0.2, fixedTotal: 12345 } });
    const 前 = await prisma.entCommission.findUniqueOrThrow({ where: { projectId: ids.a1 } });
    await 写批();
    expect(await prisma.entCommission.findUniqueOrThrow({ where: { projectId: ids.a1 } })).toEqual(前);
    expect(await 以(管, async () => 撤销确认结算(管, ids.a1, "想撤", (await 读("a1")).settleConfirmedAt!.getTime(), 时(20)))).toEqual({ ok: false, error: 上线前已固定不能撤话 });
    const 撤 = await 跑撤回({ 现在: 时(41), 名单路径: 名单路径() });
    expect(撤).toMatchObject({ 可撤: 5, 跳过: {} });
  });

  it("开关关着：迁移照写（列在库里留着），页面取数忽略它们（订单展示金额仍是合同 / 预计）；开关开着按结算", async () => {
    await 开(false);
    await 写批();
    const p = await 读("a1");
    expect(订单展示金额含来源({ ...p, phase: "订单" }, false)).toMatchObject({ 数: 120000 });
    expect(订单展示金额含来源({ ...p, phase: "订单" }, true)).toMatchObject({ 数: 110000, 来源: "结算" });
    // 待确认的行开关开着也不算数（只认已确认）
    const q = await 读("d1");
    expect(订单展示金额含来源({ ...q, phase: "订单" }, true)).not.toMatchObject({ 来源: "结算" });
  });
});

describe("四、脚本文件本身", () => {
  const 源 = () => readFileSync(path.resolve(__dirname, "../scripts/ent-settle-history.ts"), "utf8");
  it("脚本：默认只数；写要 --apply + CONFIRM=yes + 四个期望数 + --list；不写死项目 id、不写死 97；撤回走 --revert", () => {
    const s = 源();
    expect(s).toContain("--apply");
    expect(s).toContain('process.env.CONFIRM !== "yes"');
    for (const k of ["--expect-total", "--expect-confirmed", "--expect-currency", "--expect-pending", "--list", "--revert"]) expect(s).toContain(k);
    expect(s).not.toMatch(/\b97\b|\b83\b/);
    expect(s).not.toMatch(/c[a-z0-9]{24}/);
  });
  it("lib 里没有写死的日期和 new Date()（时间由调用方传）", () => {
    const 码 = ["settle-history.ts", "settle-history-run.ts"].map((f) => 读文件(path.resolve(__dirname, "../src/lib/project", f), "utf8")).join("\n");
    expect(码).not.toMatch(/new Date\(\)/);
    expect(码).not.toMatch(/20(2[5-9]|3[0-9])-[0-9]{2}-[0-9]{2}/);
  });
});

describe("五、审后修（更新时刻、写入条件、撤回留痕、期望名单数、操作人、核对）", () => {
  const 五个 = () => [ids.a1, ids.a2, ids.d1, ids.p1, ids.p2];
  const 撤回写 = (额外: Partial<Parameters<typeof 跑撤回>[0]> = {}) =>
    跑撤回({ 现在: 时(30), 名单路径: 名单路径(), apply: true, 期望名单数: 5, 批次: "t-rev", 依据: "E-1", 操作: { id: 管.id, name: 管.name }, ...额外 });

  it("写入、撤回都不顶掉「最近更新」：写入后 updatedAt 仍是原值，撤回后还是原值；名单记着改前更新时刻", async () => {
    await prisma.project.updateMany({ where: { id: { in: 五个() } }, data: { updatedAt: 时(-100) } });
    await 写批();
    for (const k of ["a1", "a2", "d1", "p1", "p2"]) expect((await 读(k)).updatedAt.getTime()).toBe(时(-100).getTime());
    expect(读名单().行.every((r) => r.改前更新时刻 === 时(-100).toISOString())).toBe(true);
    expect(await 撤回写()).toMatchObject({ 状态: "已撤", 撤了: 5 });
    for (const k of ["a1", "a2", "d1", "p1", "p2"]) expect((await 读(k)).updatedAt.getTime()).toBe(时(-100).getTime());
  });

  it("写入的当时还要核币种、合同金额、合同币种、来源没变：名单做好后任一项变了 → 整批回滚", async () => {
    await 写批({ 名单路径: path.join(目录, "w.json") });
    const 单 = JSON.parse(读文件(path.join(目录, "w.json"), "utf8")) as 名单文件;
    const 复原 = () => prisma.project.updateMany({ where: { id: { in: 五个() } }, data: { settleAmount: null, settleCurrency: null, settleStatus: null, settleSource: null, settleAt: null, settleConfirmedAt: null } });
    const 改法: [string, Record<string, unknown>][] = [["币种", { currency: "USD" }], ["合同金额", { contractAmount: 1 }], ["合同币种", { contractCurrency: "EUR" }], ["来源", { source: "别的来源" }]];
    for (const [名, 改] of 改法) {
      await 复原();
      await prisma.auditLog.deleteMany({ where: { action: 迁移动作 } });
      const 原 = await prisma.project.findUniqueOrThrow({ where: { id: ids.p1 } });
      await prisma.project.update({ where: { id: ids.p1 }, data: 改 });
      await expect(prisma.$transaction((tx) => 写入(tx, 单, { id: 管.id, name: 管.name }, 写入时刻, { 加前缀: (s) => s, 加详情: (d) => d })), 名).rejects.toThrow(/整批回滚/);
      expect(await prisma.auditLog.count({ where: { action: 迁移动作 } }), 名).toBe(0);
      await prisma.project.update({ where: { id: ids.p1 }, data: { currency: 原.currency, contractAmount: 原.contractAmount, contractCurrency: 原.contractCurrency, source: 原.source } });
    }
  });

  it("只数时列出异常状态订单条数（结算状态不是空也不是待确认 / 已确认），不进范围", async () => {
    await prisma.project.update({ where: { id: ids["x-已有"] }, data: { settleStatus: "乱写的状态" } });
    const r = await 跑迁移({ 现在: 写入时刻 });
    expect(r.数.异常状态订单).toBe(1);
    expect(r.数.总).toBe(5);
  });

  it("撤回前查写入之后有没有别的 settle-* 留痕：有就跳过（即使各列看起来没变）；迁移自己和迁移撤回的留痕不算", async () => {
    await 写批();
    await prisma.auditLog.create({ data: { userId: 管.id, userName: 管.name, action: "settle-fill", entity: "Project", entityId: ids.p1, at: 时(15), summary: "编造", detail: "{}" } });
    // 写入之前的旧留痕不算
    await prisma.auditLog.create({ data: { userId: 管.id, userName: 管.name, action: "settle-fill", entity: "Project", entityId: ids.p2, at: 时(-5), summary: "编造", detail: "{}" } });
    const 只 = await 跑撤回({ 现在: 时(30), 名单路径: 名单路径() });
    expect(只).toMatchObject({ 状态: "只数", 名单数: 5, 可撤: 4, 跳过: { 写入之后有结算留痕: 1 } });
    expect(只.状态 === "只数" && 只.跳过ids).toEqual([{ id: ids.p1, 原因: "写入之后有结算留痕" }]);
    expect(await 撤回写()).toMatchObject({ 状态: "已撤", 撤了: 4 });
    expect(await 读("p1")).toMatchObject({ settleStatus: "待确认", settleSource: "历史迁移" });
    // 再撤一遍：迁移撤回自己的留痕不让别的行被跳
    const 再 = await 跑撤回({ 现在: 时(31), 名单路径: 名单路径() });
    expect(再).toMatchObject({ 可撤: 0, 跳过: { 已是改前: 4, 写入之后有结算留痕: 1 } });
  });

  it("迁移后改了备注再撤回：撤回不把「最近更新」退回旧值，写回撤回那刻读到的当前值；结算各列照回改前", async () => {
    await prisma.project.updateMany({ where: { id: { in: 五个() } }, data: { updatedAt: 时(-100) } });
    await 写批();
    await prisma.project.update({ where: { id: ids.p1 }, data: { remark: "迁移后财务之外的人改了备注" } });
    const 改后 = (await 读("p1")).updatedAt.getTime();
    expect(改后).not.toBe(时(-100).getTime());
    expect(await 撤回写()).toMatchObject({ 状态: "已撤", 撤了: 5 });
    expect((await 读("p1")).updatedAt.getTime()).toBe(改后);
    expect(await 读("p1")).toMatchObject({ settleStatus: null, settleAmount: null, remark: "迁移后财务之外的人改了备注" });
    expect((await 读("p2")).updatedAt.getTime()).toBe(时(-100).getTime());
  });

  it("写入的 where 带更新时刻：名单做好后项目被正常编辑过（更新时刻变了）→ 整批回滚", async () => {
    await 写批({ 名单路径: path.join(目录, "w2.json") });
    const 单 = JSON.parse(读文件(path.join(目录, "w2.json"), "utf8")) as 名单文件;
    await prisma.project.updateMany({ where: { id: { in: 五个() } }, data: { settleAmount: null, settleCurrency: null, settleStatus: null, settleSource: null, settleAt: null, settleConfirmedAt: null } });
    await prisma.auditLog.deleteMany({ where: { action: 迁移动作 } });
    await prisma.project.update({ where: { id: ids.p2 }, data: { remark: "名单之后改了备注" } });
    await expect(prisma.$transaction((tx) => 写入(tx, 单, { id: 管.id, name: 管.name }, 写入时刻, { 加前缀: (s) => s, 加详情: (d) => d }))).rejects.toThrow(/整批回滚/);
    expect(await prisma.auditLog.count({ where: { action: 迁移动作 } })).toBe(0);
  });

  it("只数时给了操作人也核：销售 / 停用的停；系统管理员通过；不写库", async () => {
    const 前 = await 全库快照();
    const 销 = await prisma.user.findFirstOrThrow({ where: { email: "s1@x" } });
    expect((await 跑迁移({ 现在: 写入时刻, 操作: { id: 销.id, name: "x" } })).状态).toBe("停");
    expect((await 跑迁移({ 现在: 写入时刻, 操作: { id: 管.id, name: 管.name } })).状态).toBe("只数");
    expect(await 全库快照()).toBe(前);
  });

  it("--check 另报：写过几个、仍在订单几个、状态和写入时不同几个（财务确认一个 → 状态不同 1；退出订单一个 → 仍在订单少 1）", async () => {
    await 写批();
    expect(await 跑核对()).toMatchObject({ 写过: 5, 仍在订单: 5, 状态不同: 0 });
    expect(await 以(财务, () => 确认结算(财务, ids.p1, { 结算金额: 70000, 币种: "CNY", 底价: null }, 时(15)))).toMatchObject({ ok: true });
    expect(await 跑核对()).toMatchObject({ 写过: 5, 仍在订单: 5, 状态不同: 1 });
    await prisma.project.update({ where: { id: ids.p2 }, data: { phase: "商机" } });
    expect(await 跑核对()).toMatchObject({ 写过: 5, 仍在订单: 4, 状态不同: 1 });
  });

  it("撤回写入要给 --expect 名单行数：缺 / 对不上就停、什么都不写；对得上报「名单 N = 可撤 + 跳过」", async () => {
    await 写批();
    const 前 = await 全库快照();
    const 缺 = await 撤回写({ 期望名单数: undefined });
    expect(缺.状态).toBe("停");
    const 错 = await 撤回写({ 期望名单数: 4 });
    expect(错).toEqual({ 状态: "停", 原因: [expect.stringContaining("期望 4，名单里 5")] });
    expect(await 全库快照()).toBe(前);
    const 只 = await 跑撤回({ 现在: 时(30), 名单路径: 名单路径(), 期望名单数: 5 });
    expect(只).toMatchObject({ 状态: "只数", 名单数: 5, 可撤: 5 });
    expect(await 撤回写()).toMatchObject({ 状态: "已撤", 名单数: 5, 撤了: 5 });
  });

  it("操作人要在职且是系统管理员：停用的、销售、财务、不存在的一律停，什么都不写（写入和撤回都一样）", async () => {
    const 前 = await 全库快照();
    const 停用 = await 造人("off", "已停用管理", "ADMIN", "director");
    await prisma.user.update({ where: { id: 停用.id }, data: { active: false } });
    const 销 = await prisma.user.findFirstOrThrow({ where: { email: "s1@x" } });
    for (const id of [停用.id, 销.id, 财务.id, "不存在的id"]) {
      const r = await 写批({ 操作: { id, name: "x" } });
      expect(r.状态, id).toBe("停");
    }
    expect(await 全库快照()).toBe(前);
    expect(existsSync(名单路径())).toBe(false);
    await 写批();
    expect((await 撤回写({ 操作: { id: 销.id, name: "x" } })).状态).toBe("停");
    expect((await 读("a1")).settleStatus).toBe("已确认");
  });

  it("--check：刚写完两项都是 0；预计金额被改 / 合同金额换了档 → ① 报出来；写入之后固定的提成 → ② 报出来；上线前固定的不算", async () => {
    await prisma.entCommission.create({ data: { projectId: ids.a2, basePrice: 1, basePriceCurrency: "CNY", fixedAt: 时(-60), fixedDeal: 60000, fixedBase: 1, fixedRateBase: 0.1, fixedRatePremium: 0.2, fixedTotal: 1 } });
    await 写批();
    expect(await 跑核对()).toEqual({ 迁移行: 5, 变了: 0, 变了_金额币种: 0, 变了_分档: 0, 变了_无留痕: 0, 写后固定提成: 0, 写过: 5, 仍在订单: 5, 状态不同: 0 });
    await prisma.project.update({ where: { id: ids.p2 }, data: { amount: 31000 } });
    await prisma.project.update({ where: { id: ids.p1 }, data: { contractAmount: 90000 } }); // 待确认档 → 合同不同了 → 现在算已确认档
    expect(await 跑核对()).toMatchObject({ 变了: 2, 变了_金额币种: 1, 变了_分档: 1 });
    await prisma.project.update({ where: { id: ids.p2 }, data: { amount: 30000 } });
    await prisma.project.update({ where: { id: ids.p1 }, data: { contractAmount: 70000 } });
    expect(await 跑核对()).toMatchObject({ 变了: 0, 写后固定提成: 0 });
    await prisma.entCommission.create({ data: { projectId: ids.a1, basePrice: 1, basePriceCurrency: "CNY", fixedAt: 时(20), fixedDeal: 110000, fixedBase: 1, fixedRateBase: 0.1, fixedRatePremium: 0.2, fixedTotal: 1 } });
    expect(await 跑核对()).toMatchObject({ 变了: 0, 写后固定提成: 1 });
  });

  it("--check：来源是历史迁移的行找不到写入留痕也算「变了」；财务重填（来源变了）的不在核对范围", async () => {
    await 写批();
    await prisma.auditLog.deleteMany({ where: { action: 迁移动作, entityId: ids.p1 } });
    expect(await 跑核对()).toMatchObject({ 变了: 1, 变了_无留痕: 1 });
    expect(await 以(财务, () => 填结算(财务, ids.d1, { 结算金额: 79000, 币种: "CNY" }, 时(15)))).toMatchObject({ ok: true });
    expect(await 跑核对()).toMatchObject({ 迁移行: 4, 变了: 1 });
  });
});

describe("六、脚本入口的参数和环境", () => {
  const 源 = () => readFileSync(path.resolve(__dirname, "../scripts/ent-settle-history.ts"), "utf8");
  it("脚本：拒库路径类多余参数；缺 CRM_ENTERPRISE 或 DATABASE_URL 就停；打印连的库文件；有 --check 和 --expect；头注写着打 cjs 的命令", () => {
    const s = 源();
    expect(s).toContain("不接受库路径");
    expect(s).toContain("process.env.DATABASE_URL");
    expect(s).toContain("process.env.CRM_ENTERPRISE");
    expect(s).toContain("pragma_database_list");
    expect(s).toContain('"--check"');
    expect(s).toContain('"--expect"');
    expect(s).toContain("npx esbuild scripts/ent-settle-history.ts --bundle --platform=node --format=cjs");
    expect(s).toContain("--external:./src/generated/prisma --external:@/generated/prisma");
  });
  it("事务限时 15 秒；写入和撤回都没有 300 秒", () => {
    const r = 读文件(path.resolve(__dirname, "../src/lib/project/settle-history-run.ts"), "utf8");
    expect(r).toContain("timeout: 15_000");
    expect(r).not.toContain("300_000");
  });
});
