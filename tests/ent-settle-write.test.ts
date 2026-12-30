/**
 * 金额第一刀·写入、权限、提成锁（1212A-67C，lib/project/settle-write.ts）：
 *   一、谁能填 / 确认 / 撤销（销售、销售管理、条线总管理、系统管理员、财务、非名单只读、教练、没设角色 × 开关开 / 关）
 *   二、填的校验（负数 / 0 / 币种必填 / 小数位）、只许订单阶段、状态机、留痕
 *   三、提成：未确认不固定、确认当场固定、没底价补底价当场固定、撤销只退「因这次确认固定」的、早于确认固定的撤销不动、并发两次确认只成一笔、退出再进
 *   四、订单阶段预计成交金额只读（改项目）、合并拦、补底价提醒对象、两位财务能看提成（T-0723，不挂开关）
 * 测试数据都是编的；时间一律用注入的固定时钟（基 + 分钟），不依赖今天的日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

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
import { 可标已开票键, 权限组织 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 结算格of } from "@/lib/project/settle-card";
import { 填结算, 确认结算, 撤销确认结算, 改已开票金额, 确认后能直接改, 读结算底价 } from "@/lib/project/settle-write";
import {
  结算关着话, 不能填结算话, 不能撤销结算话, 不是订单话, 异常项目话, 已确认不能填话, 没填不能确认话, 没确认不能撤销话, 撤销要原因话, 币种必填话,
  金额零话, 金额负数话, 小数位话, 提成已固定不能改底价话, 订单预计金额只读话, 订单底价谁填话, 结算已确认不能合并, 没固定原因,
  结算历史文, 结算动作们, 补底价动作, 没确认不能改开票话, 改开票要原因话, 改开票原因太长话, 填数对不上话, 确认数对不上话, 撤销确认对不上话, 退回已更正提成动作,
} from "@/lib/project/settle-words";
import { 存项目底价, 读项目提成, 能看提成, 节点变了的提成, 提醒补底价, 补底价键, 分到人补底价提醒, 固定实际提成 } from "@/lib/project/commission-db";
import { 改项目 } from "@/lib/project/db";
import { 阶段和钱拦 } from "@/lib/enterprise/project-merge";
import { 开票列表财务, 能填结算, 能撤销结算确认 } from "@/lib/enterprise/permissions";
import { 订单展示金额含来源 } from "@/lib/project/order-amount";
import { 项目历史页, 项目结算可见 } from "@/app/(app)/customers/[id]/history-data";
import { 读项目历史 } from "@/app/(app)/customers/[id]/history-actions";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 销管: 人, 条线: 人, 财务: 人, 只读: 人, 教练: 人, 无角色: 人;

const 基 = 1_950_000_000_000; // 固定的一个毫秒时刻（只当「基准」用，不代表哪一天）
const 时 = (分: number) => new Date(基 + 分 * 60_000);

const 造人 = async (key: string, name: string, role: string, bizRole: string | null, line: string | null = null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  if (bizRole) await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 读项目 = () => prisma.project.findUniqueOrThrow({ where: { id: 项目id } });
const 读提成 = () => prisma.entCommission.findUnique({ where: { projectId: 项目id } });
const 日志 = (动作?: string[]) => prisma.auditLog.findMany({ where: { entity: "Project", entityId: 项目id, action: { in: 动作 ?? [...结算动作们] } }, orderBy: { at: "asc" } });
const 开 = async (on: boolean) => { await 写能力开关("finance-mgmt", on); };
const 补底价 = (u: 人, v: number | null, 分 = 8) => 以(u, () => 存项目底价(u, 项目id, v, 时(分)));

let 项目id = "", 客户id = "";
const 原开票财务 = [...开票列表财务];
afterEach(() => { 开票列表财务.clear(); for (const id of 原开票财务) 开票列表财务.add(id); });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  销管 = await 造人("sm", "测试销管", "MANAGER", "sales_mgr");
  条线 = await 造人("ld", "测试条线总管理", "MANAGER", "director", "内贸");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  只读 = await 造人("ro", "测试只读", "SALES", "admin");
  教练 = await 造人("co", "测试教练", "SALES", "coach");
  无角色 = await 造人("nr", "测试没设角色", "SALES", null);
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  const c = await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售.id } });
  const p = await prisma.project.create({
    data: { name: "编造订单一", customerId: c.id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY", contractAmount: 120000, contractCurrency: "CNY" },
  });
  项目id = p.id; 客户id = c.id;
  invalidateSettingsCache();
  忘掉企业版范围();
  await 开(true);
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });

const 填 = (u: 人, 金额 = 110000, 币 = "CNY", 补: Record<string, unknown> = {}, 分 = 1) => 以(u, () => 填结算(u, 项目id, { 结算金额: 金额, 币种: 币, ...补 } as never, 时(分)));
const 确认 = async (u: 人, 分 = 2, 看?: { 结算金额: number; 币种: string; 底价?: number | null; 底价币种?: string | null }) => {
  const p = await 读项目();
  const 库底价 = (await prisma.entCommission.findUnique({ where: { projectId: 项目id } }))?.basePrice ?? null;
  return 以(u, () => 确认结算(u, 项目id, { 底价: 库底价, ...(看 ?? { 结算金额: p.settleAmount ?? 0, 币种: p.settleCurrency ?? "" }) }, 时(分)));
};
// 看到的确认时刻：不指定 = 库里现在这一次（页面是新的）
const 撤销 = async (u: 人, 原因 = "金额填错了", 分 = 3, 看到的确认时刻?: number) => {
  const 现 = (await 读项目()).settleConfirmedAt?.getTime() ?? 0;
  return 以(u, () => 撤销确认结算(u, 项目id, 原因, 看到的确认时刻 ?? 现, 时(分)));
};

describe("一、谁能填 / 确认 / 撤销", () => {
  it("权限函数：填 / 确认 = 系统管理员 + 两位财务之一；撤销 = 只有系统管理员", async () => {
    const org = await 权限组织();
    const 能 = Object.fromEntries([["管", 管], ["销售", 销售], ["销管", 销管], ["条线", 条线], ["财务", 财务], ["只读", 只读], ["教练", 教练], ["无角色", 无角色]].map(([k, u]) => [k as string, [能填结算(u as 人, org), 能撤销结算确认(u as 人, org)]]));
    expect(能).toEqual({
      管: [true, true], 销售: [false, false], 销管: [false, false], 条线: [false, false],
      财务: [true, false], 只读: [false, false], 教练: [false, false], 无角色: [false, false],
    });
  });

  it("开关开着：填 / 确认只有系统管理员和财务能做；别的角色一律拒、库里一格不动、没有留痕", async () => {
    for (const u of [销售, 销管, 条线, 只读, 教练, 无角色]) {
      expect(await 填(u), u.name).toEqual({ ok: false, error: 不能填结算话 });
    }
    expect(await 读项目()).toMatchObject({ settleAmount: null, settleStatus: null, settleById: null });
    expect(await 日志()).toHaveLength(0);
    // 财务填、系统管理员填都行
    expect((await 填(财务)).ok).toBe(true);
    expect((await 填(管, 111000)).ok).toBe(true);
    // 确认：别的角色拒
    for (const u of [销售, 销管, 条线, 只读, 教练, 无角色]) {
      expect(await 确认(u), u.name).toEqual({ ok: false, error: 不能填结算话 });
    }
    expect((await 读项目()).settleStatus).toBe("待确认");
    expect((await 确认(财务)).ok).toBe(true);
  });

  it("撤销确认：只有系统管理员；财务（自己确认的也一样）、销售、销管、条线、只读、教练、没设角色都拒", async () => {
    await 填(财务); await 确认(财务);
    for (const u of [财务, 销售, 销管, 条线, 只读, 教练, 无角色]) {
      expect(await 撤销(u), u.name).toEqual({ ok: false, error: 不能撤销结算话 });
    }
    expect((await 读项目()).settleStatus).toBe("已确认");
    expect((await 撤销(管)).ok).toBe(true);
    expect((await 读项目()).settleStatus).toBe("待确认");
  });

  it("开关关着：三个函数第一句就拒（话一样），库里一格不动；库里已有的结算数据留着、取数时忽略", async () => {
    await 填(财务); await 确认(财务);
    const 前 = await 读项目();
    await 开(false);
    for (const u of [管, 财务, 销售]) {
      expect(await 填(u, 130000)).toEqual({ ok: false, error: 结算关着话 });
      expect(await 确认(u)).toEqual({ ok: false, error: 结算关着话 });
      expect(await 撤销(u)).toEqual({ ok: false, error: 结算关着话 });
    }
    expect(await 读项目()).toEqual(前);
    expect(订单展示金额含来源(await 读项目(), false).来源).toBe("合同");
    await 开(true);
    expect(订单展示金额含来源(await 读项目()).来源).toBe("结算");
  });

  it("写函数的第一句是开关、再是视图写拦、再是身份（静态：顺序不能颠倒）", async () => {
    const 源 = (await import("node:fs")).readFileSync(new URL("../src/lib/project/settle-write.ts", import.meta.url), "utf8");
    expect(源.indexOf("结算开着()")).toBeLessThan(源.indexOf("视图写拦("));
    expect(源.indexOf("视图写拦(")).toBeLessThan(源.indexOf("能填结算(me, org)"));
  });
});

describe("二、填：校验、阶段、状态机、留痕", () => {
  it("负数、0、非数字、超过两位小数、太大：拒并说明", async () => {
    expect(await 填(财务, -1)).toEqual({ ok: false, error: 金额负数话("结算金额") });
    expect(await 填(财务, 0)).toEqual({ ok: false, error: 金额零话("结算金额") });
    expect(await 填(财务, 1.005)).toEqual({ ok: false, error: 小数位话("结算金额") });
    expect((await 填(财务, Number.NaN)).ok).toBe(false);
    expect((await 填(财务, 2e12)).ok).toBe(false);
    expect(await 填(财务, 110000, "CNY", { 已开票金额: -5 })).toEqual({ ok: false, error: 金额负数话("已开票金额") });
    expect(await 填(财务, 110000, "CNY", { 已开票金额: 0 })).toEqual({ ok: false, error: 金额零话("已开票金额") });
    expect(await 填(财务, 110000, "CNY", { 底价: -3 })).toEqual({ ok: false, error: 金额负数话("底价") });
    expect(await 填(财务, 110000, "CNY", { 底价: 0 })).toEqual({ ok: false, error: 金额零话("底价") });
    expect(await 读项目()).toMatchObject({ settleAmount: null, settleStatus: null, invoicedAmount: null });
    expect(await 读提成()).toBeNull();
  });

  it("币种必填：空、全空格、不认识的都拒；小写自动转大写", async () => {
    expect(await 填(财务, 110000, "")).toEqual({ ok: false, error: 币种必填话 });
    expect(await 填(财务, 110000, "   ")).toEqual({ ok: false, error: 币种必填话 });
    expect((await 填(财务, 110000, "ZZZ")).ok).toBe(false);
    expect((await 填(财务, 110000, "人民币")).ok).toBe(false);
    expect((await 以(财务, () => 填结算(财务, 项目id, { 结算金额: 110000 } as never, 时(1)))).ok).toBe(false);
    expect((await 填(财务, 110000, "usd")).ok).toBe(true);
    expect(await 读项目()).toMatchObject({ settleCurrency: "USD", settleStatus: "待确认" });
  });

  it("填成功：存待确认，记填的人和时刻、来源「财务填」，已开票金额、底价（币种记结算币种）一起写；留痕记旧值新值", async () => {
    const r = await 填(财务, 110000.5, "CNY", { 已开票金额: 30000, 底价: 80000 });
    expect(r).toMatchObject({ ok: true, 变了: true, 状态: "待确认", 固定了提成: false, name: "编造订单一", customerId: 客户id });
    expect(await 读项目()).toMatchObject({
      settleAmount: 110000.5, settleCurrency: "CNY", settleStatus: "待确认", settleSource: "财务填", settleById: 财务.id, settleAt: 时(1),
      settleConfirmedById: null, settleConfirmedAt: null, invoicedAmount: 30000,
    });
    expect(await 读提成()).toMatchObject({ basePrice: 80000, basePriceCurrency: "CNY", fixedAt: null });
    expect(await 以(财务, () => 读结算底价(prisma, 项目id))).toEqual({ 底价: 80000, 币种: "CNY", 已固定: false, 记录人: 财务.id });
    const 痕 = await 日志();
    expect(痕).toHaveLength(1);
    expect(痕[0]).toMatchObject({ action: "settle-fill", userId: 财务.id, userName: "测试财务甲" });
    expect(痕[0].at.getTime()).toBe(时(1).getTime());
    expect(JSON.parse(痕[0].detail!)).toMatchObject({ 改前: { 结算金额: null, 状态: null, 底价: null }, 改后: { 结算金额: 110000.5, 币种: "CNY", 状态: "待确认", 已开票金额: 30000, 底价: 80000 }, 负责人: 销售.id });
    // 同值再填 = 没变，不重复留痕
    expect(await 填(财务, 110000.5, "CNY", { 已开票金额: 30000, 底价: 80000 }, 5)).toMatchObject({ ok: true, 变了: false, 状态: "待确认" });
    expect(await 日志()).toHaveLength(1);
    // 改值再填：待确认状态下可改，新一条留痕带旧值
    expect(await 填(财务, 111000, "CNY", {}, 6)).toMatchObject({ ok: true, 变了: true });
    const 痕2 = await 日志();
    expect(痕2).toHaveLength(2);
    expect(JSON.parse(痕2[1].detail!)).toMatchObject({ 改前: { 结算金额: 110000.5 }, 改后: { 结算金额: 111000 } });
    // 没传已开票金额 / 底价 = 不动
    expect(await 读项目()).toMatchObject({ invoicedAmount: 30000 });
    expect(await 读提成()).toMatchObject({ basePrice: 80000 });
    // 传 null = 清空
    expect(await 填(财务, 111000, "CNY", { 已开票金额: null, 底价: null }, 7)).toMatchObject({ ok: true, 变了: true });
    expect(await 读项目()).toMatchObject({ invoicedAmount: null });
    expect(await 读提成()).toMatchObject({ basePrice: null, basePriceCurrency: null });
  });

  it("只许订单阶段、没删、结局不是异常状态：商机、异常状态、回收站里的都拒；不存在的 id 回「不在了」", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { phase: "商机", node: "方案敲定" } });
    expect(await 填(财务)).toEqual({ ok: false, error: 不是订单话 });
    expect(await 确认(财务)).toEqual({ ok: false, error: 不是订单话 });
    await prisma.project.update({ where: { id: 项目id }, data: { phase: "订单", node: "生产备货", result: "异常状态" } });
    expect(await 填(财务)).toEqual({ ok: false, error: 异常项目话 });
    await prisma.project.update({ where: { id: 项目id }, data: { result: null, deletedAt: new Date(基) } });
    expect((await 填(财务)).ok).toBe(false);
    expect((await 以(财务, () => 填结算(财务, "没有这个id", { 结算金额: 1, 币种: "CNY" }, 时(1)))).ok).toBe(false);
    // 回收站里的项目：企业版范围下读不到，用原生查询核对金额一格没动
    expect(await prisma.$queryRaw<{ settleAmount: number | null }[]>`select settleAmount from Project where id = ${项目id}`).toEqual([{ settleAmount: null }]);
  });

  it("确认：没填不能确认；填了才能；确认后财务和系统管理员都不能直接改（要先撤销）；重复确认 = 没变", async () => {
    expect(await 确认(财务)).toEqual({ ok: false, error: 没填不能确认话 });
    await 填(财务);
    const r = await 确认(财务);
    expect(r).toMatchObject({ ok: true, 变了: true, 状态: "已确认", 固定了提成: false, 没固定原因: 没固定原因.没底价 });
    expect(await 读项目()).toMatchObject({ settleStatus: "已确认", settleConfirmedById: 财务.id, settleConfirmedAt: 时(2), settleAmount: 110000 });
    expect(await 填(财务, 120000, "CNY", {}, 4)).toEqual({ ok: false, error: 已确认不能填话 });
    expect(await 填(管, 120000, "CNY", {}, 4)).toEqual({ ok: false, error: 已确认不能填话 });
    expect(确认后能直接改(财务, null)).toBe(false);
    expect(await 确认(管, 5)).toMatchObject({ ok: true, 变了: false, 状态: "已确认" });
    const 痕 = await 日志();
    expect(痕.map((x) => x.action)).toEqual(["settle-fill", "settle-confirm"]);
    expect(JSON.parse(痕[1].detail!)).toMatchObject({ 改后: { 状态: "已确认", 结算金额: 110000, 确认人: 财务.id } });
  });

  it("历史迁移写进来的待确认（来源「历史迁移」）：财务能核对后直接确认；财务改了值来源变「财务填」", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { settleAmount: 100000, settleCurrency: "CNY", settleStatus: "待确认", settleSource: "历史迁移" } });
    expect((await 确认(财务)).ok).toBe(true);
    expect(await 读项目()).toMatchObject({ settleSource: "历史迁移", settleStatus: "已确认" });
    await 撤销(管);
    await 填(财务, 101000);
    expect(await 读项目()).toMatchObject({ settleSource: "财务填", settleAmount: 101000 });
  });
});

describe("三、提成：固定、不固定、撤销退回", () => {
  const 造底价 = (base = 80000, 币 = "CNY") => prisma.entCommission.create({ data: { projectId: 项目id, basePrice: base, basePriceCurrency: 币 } });

  it("未确认不固定：开着开关时赢单（节点变了）不再自动固定；关着和以前一样固定", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { phase: "商机", node: "方案敲定" } });
    await 造底价();
    const 赢 = () => prisma.$transaction((tx) => 节点变了的提成(tx, 项目id, { phase: "商机", node: "方案敲定" }, { phase: "订单", node: "生产备货" }, { id: 销售.id }));
    await prisma.project.update({ where: { id: 项目id }, data: { phase: "订单", node: "生产备货" } });
    await 赢();
    expect((await 读提成())!.fixedAt).toBeNull();
    // 关着：和现在逐字一样，赢单当场固定
    await 开(false);
    await 赢();
    expect(await 读提成()).toMatchObject({ fixedDeal: 120000, fixedBase: 80000 });
    expect((await 读提成())!.fixedAt).toBeInstanceOf(Date);
  });

  it("填了但没确认也不固定；确认当场固定（底价已有）：成交金额按结算金额、固定时刻 = 确认时刻", async () => {
    await 造底价();
    await 填(财务);
    expect((await 读提成())!.fixedAt).toBeNull();
    const r = await 确认(财务);
    expect(r).toMatchObject({ ok: true, 固定了提成: true });
    expect(r).not.toHaveProperty("没固定原因");
    const c = (await 读提成())!;
    expect(c).toMatchObject({ fixedDeal: 110000, fixedBase: 80000 });
    expect(c.fixedAt!.getTime()).toBe(时(2).getTime());
    expect(c.fixedTotal).toBeGreaterThan(0);
  });

  it("确认时没有底价：先不固定；之后财务补了底价（存项目底价）当场固定；不是负责人也不是财务的不能填", async () => {
    await 填(财务); await 确认(财务);
    expect(await 读提成()).toBeNull();
    expect(await 补底价(只读, 80000)).toEqual({ ok: false, error: 订单底价谁填话 });
    const r = await 补底价(财务, 80000);
    expect(r).toMatchObject({ ok: true, 变了: true, 固定了: true });
    const c = (await 读提成())!;
    expect(c).toMatchObject({ basePrice: 80000, basePriceCurrency: "CNY", fixedDeal: 110000, fixedBase: 80000 });
    expect(c.fixedAt).toBeInstanceOf(Date);
  });

  it("财务补结算底价：留一条「补结算底价」（和填结算 / 改已开票金额同一套）进历史；开关关着的普通填底价不留", async () => {
    await 填(财务); await 确认(财务);
    const r = await 补底价(财务, 80000);
    expect(r).toMatchObject({ ok: true, 变了: true, 固定了: true });
    const 痕 = await 日志([补底价动作]);
    expect(痕).toHaveLength(1);
    expect(痕[0]).toMatchObject({ userId: 财务.id, userName: 财务.name, action: "settle-base", entity: "Project", entityId: 项目id });
    expect(JSON.parse(痕[0].detail!)).toMatchObject({ 改前: { 底价: null }, 改后: { 底价: 80000, 币种: "CNY" }, 固定了提成: true });
    expect([...结算动作们]).toContain("settle-base");
    // 同值再存 = 没变，不再留
    await 补底价(财务, 80000, 9);
    expect(await 日志([补底价动作])).toHaveLength(1);
    // 历史里：看得到底价的人见钱数，看不到的只见动作
    const 叫 = () => "某人";
    expect(结算历史文({ action: 痕[0].action, detail: 痕[0].detail }, 叫, { 金额: true, 底价: true })).toMatchObject({ 文: "补结算底价", 因: expect.arrayContaining(["底价 — → 80,000 CNY"]) });
    const 无底价 = 结算历史文({ action: 痕[0].action, detail: 痕[0].detail }, 叫, { 金额: true, 底价: false });
    expect(无底价.文).toBe("补结算底价");
    expect(JSON.stringify(无底价)).not.toMatch(/80,?000/);
    expect(JSON.stringify(结算历史文({ action: 痕[0].action, detail: 痕[0].detail }, 叫))).not.toMatch(/80,?000/);
  });

  it("补结算底价进历史变更 → 项目（服务端出数据）：能看底价的人见钱数，只看金额的 / 教练 / 不传可见范围只见动作", async () => {
    await prisma.projectMember.create({ data: { projectId: 项目id, userId: 教练.id, inviteStatus: "JOINED" } });
    await 填(财务); await 确认(财务);
    await 补底价(财务, 80000);
    const 看 = async (u: 人) => 以(u, () => 项目结算可见(u as never, 项目id));
    const 文 = async (u: 人 | null) => JSON.stringify((await 项目历史页(项目id, (x) => x, null, u ? await 看(u) : undefined)).行们);
    for (const u of [管, 财务, 销售]) {
      const t = await 文(u);
      expect(t, u.name).toContain("补结算底价");
      expect(t, u.name).toContain("80,000");
    }
    const 练 = await 文(教练);
    expect(练).toContain("补结算底价");
    expect(练).not.toContain("80,000");
    const 默认 = await 文(null);
    expect(默认).toContain("补结算底价");
    expect(默认).not.toContain("80,000");
  });

  it("补底价：结算币种不是人民币时底价币种记结算币种，确认后补底价也能固定", async () => {
    await 填(财务, 20000, "USD"); await 确认(财务);
    const r = await 补底价(财务, 15000);
    expect(r).toMatchObject({ ok: true, 固定了: true });
    expect(await 读提成()).toMatchObject({ basePriceCurrency: "USD", fixedDeal: 20000, fixedBase: 15000 });
  });

  it("没确认就补底价：写得进（财务），但不固定；之后确认当场固定", async () => {
    await 填(财务);
    const r = await 补底价(财务, 80000);
    expect(r).toMatchObject({ ok: true, 变了: true, 固定了: false });
    expect((await 读提成())!.fixedAt).toBeNull();
    expect(await 确认(财务)).toMatchObject({ ok: true, 固定了提成: true });
  });

  it("开关关着：负责人照旧能填订单阶段的底价（和现在逐字一样），赢单固定走老规矩", async () => {
    await 开(false);
    expect(await 补底价(销售, 80000)).toMatchObject({ ok: true, 变了: true, 固定了: true });
    expect(await 读提成()).toMatchObject({ fixedDeal: 120000 });
  });

  it("撤销只退回「因这次确认才固定」的提成：确认时固定的退回；补底价时固定的也退回；清确认人和时刻、改回待确认、留痕写原因", async () => {
    await 造底价();
    await 填(财务); await 确认(财务);
    expect((await 读提成())!.fixedAt).not.toBeNull();
    const r = await 撤销(管, "  金额填错了  ", 10);
    expect(r).toMatchObject({ ok: true, 变了: true, 状态: "待确认", 退回提成: 1 });
    expect(await 读提成()).toMatchObject({ fixedAt: null, fixedDeal: null, fixedBase: null, fixedTotal: null, basePrice: 80000 });
    expect(await 读项目()).toMatchObject({ settleStatus: "待确认", settleConfirmedById: null, settleConfirmedAt: null, settleAmount: 110000 });
    const 痕 = await 日志();
    expect(痕.map((x) => x.action)).toEqual(["settle-fill", "settle-confirm", "settle-revoke"]);
    expect(痕[2].summary).toContain("原因：金额填错了");
    expect(JSON.parse(痕[2].detail!)).toMatchObject({ 原因: "金额填错了", 退回提成: 1, 改前: { 状态: "已确认", 确认人: 财务.id } });
    expect(痕[2].summary + 痕[2].detail).not.toContain("提成合计"); // 留痕里不写提成金额
    // 重新确认后再算
    expect(await 确认(财务, 11)).toMatchObject({ ok: true, 固定了提成: true });
    expect((await 读提成())!.fixedAt!.getTime()).toBe(时(11).getTime());
    // 补底价才固定的：撤销也退回
    await 撤销(管, "再撤一次", 12);
    await prisma.entCommission.update({ where: { projectId: 项目id }, data: { basePrice: null } });
    await 确认(财务, 13);
    expect((await 读提成())!.fixedAt).toBeNull();
    await 补底价(财务, 79000, 15);
    expect((await 读提成())!.fixedAt).not.toBeNull();
    expect(await 撤销(管, "补底价后也撤", 14)).toMatchObject({ ok: true, 退回提成: 1 });
    expect((await 读提成())!.fixedAt).toBeNull();
  });

  it("撤销原因必填（空、全空格拒）、最多 200 字；没确认的不能撤销", async () => {
    await 填(财务);
    expect(await 撤销(管, "原因")).toEqual({ ok: false, error: 没确认不能撤销话 });
    await 确认(财务);
    expect(await 撤销(管, "")).toEqual({ ok: false, error: 撤销要原因话 });
    expect(await 撤销(管, "   ")).toEqual({ ok: false, error: 撤销要原因话 });
    expect((await 撤销(管, "字".repeat(201))).ok).toBe(false);
    expect((await 读项目()).settleStatus).toBe("已确认");
    expect((await 撤销(管, "字".repeat(200))).ok).toBe(true);
  });

  it("提成早于结算确认就固定：确认不动它，撤销确认能撤、提成不动", async () => {
    await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 80000, basePriceCurrency: "CNY", fixedAt: 时(-600), fixedDeal: 120000, fixedBase: 80000, fixedRateBase: 2, fixedRatePremium: 30, fixedTotal: 12000 } });
    await 填(财务);
    expect(await 以(财务, () => 填结算(财务, 项目id, { 结算金额: 110000, 币种: "CNY", 底价: 70000 }, 时(1)))).toEqual({ ok: false, error: 提成已固定不能改底价话 });
    const r = await 确认(财务);
    expect(r).toMatchObject({ ok: true, 固定了提成: false, 没固定原因: 没固定原因.已固定 });
    expect(await 读提成()).toMatchObject({ fixedDeal: 120000, fixedTotal: 12000 });
    expect(await 撤销(管)).toMatchObject({ ok: true, 退回提成: 0 });
    expect(await 读项目()).toMatchObject({ settleStatus: "待确认" });
    expect(await 读提成()).toMatchObject({ fixedDeal: 120000, fixedTotal: 12000 });
  });

  it("历史迁移已确认（确认人空）、提成早已固定：能撤销确认，提成不动", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { settleAmount: 100000, settleCurrency: "CNY", settleStatus: "已确认", settleSource: "历史迁移" } });
    await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 80000, fixedAt: 时(-100), fixedDeal: 100000, fixedBase: 80000, fixedRateBase: 2, fixedRatePremium: 30, fixedTotal: 9000 } });
    // 确认时刻空的迁移行：页面没传 0 而传了别的时刻 = 页面不是库里这一次，先按对不上拒
    expect(await 撤销(管, "金额填错了", 3, 时(5).getTime())).toEqual({ ok: false, error: 撤销确认对不上话 });
    expect(await 撤销(管)).toMatchObject({ ok: true, 退回提成: 0 });
    expect(await 读提成()).toMatchObject({ fixedTotal: 9000 });
  });

  it("撤销框的「提成早固定」：早固定（确认时刻有或空）标上，随确认固定不标", async () => {
    const 早固定 = async () => 以(管, async () => (await 结算格of(管, await 权限组织(), await 读项目(), () => null, false, prisma))?.提成早固定);
    await 造底价();
    await 填(财务); await 确认(财务);
    expect(await 早固定()).toBeUndefined(); // 随确认一起固定
    await prisma.entCommission.update({ where: { projectId: 项目id }, data: { fixedAt: 时(-600) } });
    expect(await 早固定()).toBe(true);
    await prisma.project.update({ where: { id: 项目id }, data: { settleConfirmedAt: null, settleConfirmedById: null, settleSource: "历史迁移" } });
    expect(await 早固定()).toBe(true);
  });

  it("底价币种和结算币种对不上：确认不固定并说明", async () => {
    await 造底价(80000, "USD");
    await 填(财务, 110000, "CNY");
    // 填时没传底价：库里底价币种还是 USD
    const r = await 确认(财务);
    expect(r).toMatchObject({ ok: true, 固定了提成: false, 没固定原因: 没固定原因.币种对不上 });
  });

  it("并发两次确认只成一笔：一笔确认、一次固定、一条留痕", async () => {
    await 造底价();
    await 填(财务);
    const [甲, 乙] = await Promise.all([确认(财务, 20), 确认(管, 21)]);
    expect([甲, 乙].filter((x) => x.ok && x.变了)).toHaveLength(1);
    expect([甲, 乙].every((x) => x.ok)).toBe(true);
    expect((await 日志(["settle-confirm"]))).toHaveLength(1);
    expect(await prisma.entCommission.count({ where: { projectId: 项目id, fixedAt: { not: null } } })).toBe(1);
    expect((await 读项目()).settleStatus).toBe("已确认");
  });

  it("并发两次撤销只退一笔", async () => {
    await 造底价();
    await 填(财务); await 确认(财务);
    const [甲, 乙] = await Promise.all([撤销(管, "甲", 30), 撤销(管, "乙", 31)]);
    expect([甲, 乙].filter((x) => x.ok)).toHaveLength(1);
    expect((await 日志(["settle-revoke"]))).toHaveLength(1);
  });

  it("退出订单阶段：已确认改回待确认、这次固定的提成一起退回、留痕；再进来不自动生效，要重新确认", async () => {
    await 造底价();
    await 填(财务); await 确认(财务);
    expect((await 读提成())!.fixedAt).not.toBeNull();
    await prisma.project.update({ where: { id: 项目id }, data: { phase: "商机", node: "方案敲定" } });
    await prisma.$transaction((tx) => 节点变了的提成(tx, 项目id, { phase: "订单", node: "生产备货" }, { phase: "商机", node: "方案敲定" }, { id: 管.id }, 时(40)));
    expect(await 读项目()).toMatchObject({ settleStatus: "待确认", settleConfirmedById: null, settleConfirmedAt: null, settleAmount: 110000 });
    expect((await 读提成())!.fixedAt).toBeNull();
    const 痕 = await 日志(["settle-exit"]);
    expect(痕).toHaveLength(1);
    expect(痕[0].summary).toContain("结算确认退回待确认");
    // 再进订单：不自动固定
    await prisma.project.update({ where: { id: 项目id }, data: { phase: "订单", node: "生产备货" } });
    await prisma.$transaction((tx) => 节点变了的提成(tx, 项目id, { phase: "商机", node: "方案敲定" }, { phase: "订单", node: "生产备货" }, { id: 销售.id }));
    expect((await 读提成())!.fixedAt).toBeNull();
    expect(订单展示金额含来源(await 读项目()).来源).toBe("合同");
    expect(await 确认(财务, 41)).toMatchObject({ ok: true, 固定了提成: true });
  });
});

describe("四、预计成交金额只读、合并、补底价提醒、财务不见提成", () => {
  it("订单阶段预计成交金额只读：开着时改项目改金额 / 币种被拒、金额没变；改名称照旧；赢单前（商机）照旧；关着照旧", async () => {
    expect(await 以(销售, () => 改项目(销售, 项目id, { amount: 999 }))).toEqual({ ok: false, error: 订单预计金额只读话 });
    expect(await 以(销售, () => 改项目(销售, 项目id, { currency: "USD" }))).toEqual({ ok: false, error: 订单预计金额只读话 });
    expect((await 读项目()).amount).toBe(100000);
    expect(await 以(销售, () => 改项目(销售, 项目id, { name: "新名字" }))).toMatchObject({ ok: true });
    expect(await 以(销售, () => 改项目(销售, 项目id, { amount: 100000 }))).toMatchObject({ ok: true }); // 传同值 = 没变
    await prisma.project.update({ where: { id: 项目id }, data: { phase: "商机", node: "方案敲定" } });
    expect(await 以(销售, () => 改项目(销售, 项目id, { amount: 888 }))).toMatchObject({ ok: true });
    expect((await 读项目()).amount).toBe(888);
    await prisma.project.update({ where: { id: 项目id }, data: { phase: "订单", node: "生产备货" } });
    await 开(false);
    expect(await 以(销售, () => 改项目(销售, 项目id, { amount: 777 }))).toMatchObject({ ok: true });
    expect((await 读项目()).amount).toBe(777);
  });

  it("合并：任一方结算已确认就拦并说明；没确认不拦（线索阶段）", () => {
    const 因 = 阶段和钱拦({ name: "项目甲", phase: "线索", settleStatus: "已确认" }, "留下", { 回款: 0, 提成: 0 });
    expect(因).toContain(结算已确认不能合并("项目甲"));
    expect(阶段和钱拦({ name: "项目甲", phase: "线索", settleStatus: "待确认" }, "并掉", { 回款: 0, 提成: 0 })).toEqual([]);
    expect(阶段和钱拦({ name: "项目甲", phase: "线索" }, "并掉", { 回款: 0, 提成: 0 })).toEqual([]);
  });

  it("补底价提醒：开着时发给负责人本人和财务名单（在职）；名单空 = 只发本人；同一收件人只发一次；关着照旧发负责人", async () => {
    await prisma.$transaction(async (tx) => { await tx.entNotice.deleteMany(); });
    expect(await prisma.$transaction((tx) => 提醒补底价(tx, 项目id))).toBe(1);
    const 们 = await prisma.entNotice.findMany({ where: { dedupeKey: 补底价键(项目id) } });
    expect(们.map((x) => x.userId).sort()).toEqual([财务.id, 销售.id].sort());
    for (const x of 们) expect(x.title).toContain("结算底价");
    expect(await prisma.$transaction((tx) => 提醒补底价(tx, 项目id))).toBe(0);
    // 名单空
    await prisma.entNotice.deleteMany();
    await setSetting(可标已开票键, []);
    invalidateSettingsCache();
    expect(await prisma.$transaction((tx) => 提醒补底价(tx, 项目id))).toBe(1);
    expect((await prisma.entNotice.findMany({ where: { dedupeKey: 补底价键(项目id) } })).map((x) => x.userId)).toEqual([销售.id]);
    await prisma.entNotice.deleteMany();
    // 在途提醒（之前发给负责人的）不挡财务那条
    await setSetting(可标已开票键, [财务.id]);
    invalidateSettingsCache();
    await prisma.entNotice.create({ data: { userId: 销售.id, kind: "提成", title: "旧提醒", body: "", link: "", dedupeKey: 补底价键(项目id), feishuStatus: "没推" } });
    expect(await prisma.$transaction((tx) => 提醒补底价(tx, 项目id))).toBe(1);
    expect(await prisma.entNotice.count({ where: { dedupeKey: 补底价键(项目id), userId: 财务.id } })).toBe(1);
    // 关着：发负责人
    await prisma.entNotice.deleteMany();
    await 开(false);
    expect(await prisma.$transaction((tx) => 提醒补底价(tx, 项目id))).toBe(1);
    expect((await prisma.entNotice.findMany({ where: { dedupeKey: 补底价键(项目id) } })).map((x) => x.userId)).toEqual([销售.id]);
  });

  it("两位财务能看提成（不挂开关，T-0723 覆盖 E-593 / E-618）：能看提成 = 真、读项目提成有卡（含待判定那条）；系统管理员、负责人照旧能看", async () => {
    await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 80000, fixedAt: 时(-5), fixedDeal: 120000, fixedBase: 80000, fixedRateBase: 2, fixedRatePremium: 30, fixedTotal: 12000 } });
    const 全 = await prisma.project.findUniqueOrThrow({ where: { id: 项目id } });
    const 读 = async (u: 人) => 读项目提成(u, 全, [], await 权限组织(), () => "某人", prisma);
    for (const 开着 of [true, false]) {
      await 开(开着);
      expect(await 读(财务), `开关 ${开着}`).toMatchObject({ 实际: expect.objectContaining({ 合计: 12000 }) });
      expect(能看提成(财务, 全, new Set(), await 权限组织())).toBe(true);
      expect(await 读(管)).toMatchObject({ 实际: expect.objectContaining({ 合计: 12000 }) });
      expect(await 读(销售)).not.toBeNull();
    }
    // 待判定那条也给财务看（不能判）
    await prisma.project.update({ where: { id: 项目id }, data: { commissionOfflinePendingAt: 时(-1) } });
    const 待 = await prisma.project.findUniqueOrThrow({ where: { id: 项目id } });
    expect(await 读项目提成(财务, 待, [], await 权限组织(), () => "某人", prisma)).toMatchObject({ 能判待判定: false });
    // 同一个只读管理员不在两位财务名单里：照旧
    expect(能看提成(只读, 全, new Set(), await 权限组织())).toBe(true);
  });

  it("首页 AI 查提成表按行为验：两位财务查得到提成行（开关开 / 关都一样，T-0723），系统管理员照旧查得到", async () => {
    await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 80000, fixedAt: 时(-5), fixedDeal: 120000, fixedBase: 80000, fixedRateBase: 2, fixedRatePremium: 30, fixedTotal: 12000 } });
    // 提成分配表只列组员那几行（负责人拿剩下的，T-1750）
    const 组员 = (await prisma.user.create({ data: { email: "m1@x", name: "测试组员", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: 组员, bizRole: "sales" } });
    await prisma.projectMember.create({ data: { projectId: 项目id, userId: 组员, inviteStatus: "JOINED" } });
    await prisma.entCommissionSplit.create({ data: { projectId: 项目id, userId: 组员, percent: 30, setById: 管.id } });
    忘掉企业版范围();
    const 跑 = (工具: string, args: Record<string, unknown>, me: 人) =>
      以谁的身份(me.id, () => TOOLS.find((t) => t.name === 工具)!.run(args, { userId: me.id, userName: me.name, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [] } as never));
    const 列 = async (表: string, u: 人) => {
      await 跑("list_projects", {}, u); // 先暖一下可见范围缓存
      const r = (await 跑("query_records", { 表 }, u)).data as { 结果?: Record<string, unknown>[] };
      // 提成表的「所属项目」列出的是项目名（不是 id）
      return (r.结果 ?? []).map((x) => x["所属项目"]);
    };
    for (const 开着 of [true, false]) {
      await 开(开着);
      for (const 表 of ["提成", "提成分配"]) {
        expect(await 列(表, 财务), `财务 ${表} 开关 ${开着}`).toContain("编造订单一");
        expect(await 列(表, 管), `管 ${表} 开关 ${开着}`).toContain("编造订单一");
      }
    }
  });
});

describe("五、留痕文字、动作名登记", () => {
  it("历史变更里的文字：有权看钱的人（可见 = 金额 + 底价）才出结算金额；填 / 确认 / 撤销 / 退出，都不带提成金额", () => {
    const 全见 = { 金额: true, 底价: true };
    const 叫 = (id: string | null) => (id ? "某人" : null);
    const 填文 = 结算历史文({ action: "settle-fill", detail: JSON.stringify({ 改前: { 结算金额: null, 币种: null, 已开票金额: null, 底价: null }, 改后: { 结算金额: 110000, 币种: "CNY", 已开票金额: 30000, 底价: 80000 }, 负责人: "x" }) }, 叫, 全见);
    expect(填文.文).toBe("填结算（待确认）");
    expect(填文.因.join("；")).toContain("110,000 CNY");
    expect(填文.因).toContain("负责人 某人");
    expect(结算历史文({ action: "settle-confirm", detail: JSON.stringify({ 改后: { 结算金额: 110000, 币种: "CNY" }, 固定了提成: true }) }, 叫, 全见)).toMatchObject({ 文: "确认结算", 因: ["结算金额 110,000 CNY", "提成已按它固定"] });
    expect(结算历史文({ action: "settle-revoke", detail: JSON.stringify({ 原因: "填错", 退回提成: 1 }) }, 叫, 全见)).toMatchObject({ 文: "撤销结算确认", 因: ["原因：填错", "因这次确认固定的提成已退回"] });
    expect(结算历史文({ action: "settle-exit", detail: "{}" }, 叫).文).toContain("退回待确认");
    expect(结算历史文({ action: "settle-fill", detail: "坏的" }, 叫).文).toBe("填结算（待确认）");
  });

  it("各结算动作名都在操作日志的叫法和颜色表里、历史变更按它们列", async () => {
    const fs = await import("node:fs");
    const tab = fs.readFileSync(new URL("../src/app/(app)/settings/AuditTab.tsx", import.meta.url), "utf8");
    for (const a of 结算动作们) expect(tab, a).toContain(`"${a}"`);
    const hist = fs.readFileSync(new URL("../src/app/(app)/customers/[id]/history-data.ts", import.meta.url), "utf8");
    expect(hist).toContain("开票和结算动作们");
    expect(hist).not.toMatch(/\.\.\.已开票动作们/);
  });
});

describe("六、审后修（1212A-67C 审后 10 条）", () => {
  const 读卡 = async (u: 人) => 读项目提成(u, await prisma.project.findUniqueOrThrow({ where: { id: 项目id } }), [], await 权限组织(), () => "某人", prisma);
  const 迁移确认 = (确认分: number | null) => prisma.project.update({
    where: { id: 项目id },
    data: { settleAmount: 100000, settleCurrency: "CNY", settleStatus: "已确认", settleSource: "历史迁移", settleConfirmedAt: 确认分 == null ? null : 时(确认分), settleConfirmedById: 财务.id },
  });

  it("1 历史迁移行有确认时刻：补底价时调用方取的时刻早于确认时刻，固定时刻也不早于确认时刻，之后能撤销并退回提成", async () => {
    await 迁移确认(5);
    const r = await 补底价(财务, 80000, 3); // 现在 = 分 3，早于确认的分 5
    expect(r).toMatchObject({ ok: true, 固定了: true });
    expect((await 读提成())!.fixedAt!.getTime()).toBe(时(5).getTime());
    expect(await 撤销(管, "迁移的金额不对", 9)).toMatchObject({ ok: true, 退回提成: 1 });
    expect(await 读提成()).toMatchObject({ fixedAt: null, basePrice: 80000 });
    // 补底价的时刻晚于确认时刻：就用它
    await 迁移确认(5);
    await 补底价(财务, 81000, 10);
    expect((await 读提成())!.fixedAt!.getTime()).toBe(时(10).getTime());
    expect(await 撤销(管, "再撤", 11)).toMatchObject({ ok: true, 退回提成: 1 });
  });

  it("1 早固定的能撤、提成不动：迁移行有确认时刻、提成固定时刻早于它", async () => {
    await 迁移确认(5);
    await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 80000, basePriceCurrency: "CNY", fixedAt: 时(-3), fixedDeal: 100000, fixedBase: 80000, fixedRateBase: 2, fixedRatePremium: 30, fixedTotal: 9000 } });
    expect(await 撤销(管)).toMatchObject({ ok: true, 退回提成: 0 });
    expect(await 读提成()).toMatchObject({ fixedTotal: 9000 });
  });

  it("并发：确认与补底价同时来：谁先到都只固定一次；补底价先到则确认按「底价对不上」被拒、刷新重确认后固定；补底价取的时刻比确认还早也不早于确认时刻；之后撤销能退回", async () => {
    await 填(财务);
    const [甲, 乙] = await Promise.all([确认(财务, 20), 补底价(财务, 80000, 19)]);
    expect(乙.ok).toBe(true); // 补底价怎么都成（没固定前可补）
    if (!甲.ok) {
      // 补底价先落库：甲页面上看到的底价是空、库里已是 80000 → 确认数对不上，库里没确认；刷新后按新数确认
      expect(甲).toEqual({ ok: false, error: 确认数对不上话 });
      expect(await 读项目()).toMatchObject({ settleStatus: "待确认" });
      expect(await 确认(财务, 20)).toMatchObject({ ok: true, 固定了提成: true });
    }
    expect(await prisma.entCommission.count({ where: { projectId: 项目id, fixedAt: { not: null } } })).toBe(1);
    expect((await 读提成())!.fixedAt!.getTime()).toBeGreaterThanOrEqual(时(19).getTime());
    expect(await 撤销(管, "并发后撤", 30)).toMatchObject({ ok: true, 退回提成: 1 });
  });

  it("先确认（没底价、不固定）再补底价、补底价取的时刻比确认早：固定时刻不早于确认时刻，之后撤销能退回", async () => {
    await 填(财务);
    expect(await 确认(财务, 20)).toMatchObject({ ok: true, 固定了提成: false });
    expect(await 补底价(财务, 80000, 19)).toMatchObject({ ok: true, 固定了: true });
    expect(await prisma.entCommission.count({ where: { projectId: 项目id, fixedAt: { not: null } } })).toBe(1);
    expect((await 读提成())!.fixedAt!.getTime()).toBeGreaterThanOrEqual(时(20).getTime());
    expect(await 撤销(管, "补底价后撤", 30)).toMatchObject({ ok: true, 退回提成: 1 });
  });

  it("并发：撤销与补底价同时来，最后一定是「待确认、没固定」，不会剩下一条没确认却固定了的提成", async () => {
    await 填(财务); await 确认(财务);
    const [甲, 乙] = await Promise.all([撤销(管, "同时撤", 40), 补底价(财务, 80000, 41)]);
    expect(甲.ok).toBe(true);
    expect(乙.ok).toBe(true);
    expect((await 读项目()).settleStatus).toBe("待确认");
    expect((await 读提成())?.fixedAt ?? null).toBeNull();
  });

  it("并发：两次补底价同时来只固定一次、一笔提成", async () => {
    await 填(财务); await 确认(财务);
    await Promise.all([补底价(财务, 80000, 50), 补底价(管, 79000, 51)]);
    expect(await prisma.entCommission.count({ where: { projectId: 项目id, fixedAt: { not: null } } })).toBe(1);
  });

  it("2 历史变更分角色（服务端出数据）：只读创建人不出任何金额；底价只给能看提成或能填结算的人，教练不给；没传可见范围一个钱数都不出", async () => {
    const 渠运 = await 造人("ch", "测试渠运", "SALES", "channel_ops");
    await prisma.project.update({ where: { id: 项目id }, data: { creatorId: 渠运.id } });
    await prisma.projectMember.create({ data: { projectId: 项目id, userId: 教练.id, inviteStatus: "JOINED" } });
    await 填(财务, 110000, "CNY", { 已开票金额: 30000, 底价: 80000 });
    await 确认(财务);
    await 撤销(管, "核对后重填");
    const 看 = async (u: 人) => 以(u, () => 项目结算可见(u as never, 项目id));
    const 文 = async (u: 人 | null) => JSON.stringify((await 项目历史页(项目id, (x) => x, null, u ? await 看(u) : undefined)).行们);
    const 钱们 = ["110,000", "80,000", "30,000"];
    for (const u of [管, 财务, 销售]) {
      const t = await 文(u);
      expect(t, u.name).toContain("填结算");
      for (const 钱 of 钱们) expect(t, `${u.name} ${钱}`).toContain(钱);
    }
    expect(await 看(渠运)).toEqual({ 金额: false, 底价: false });
    const 渠 = await 文(渠运);
    expect(渠).toContain("填结算"); // 事件在、数不在
    for (const 钱 of 钱们) expect(渠, `渠运 ${钱}`).not.toContain(钱);
    expect(渠).not.toContain("提成已");
    expect((await 看(教练)).底价).toBe(false);
    expect(await 文(教练), "教练").not.toContain("80,000");
    const 默认 = await 文(null);
    for (const 钱 of 钱们) expect(默认, `不传可见范围 ${钱}`).not.toContain(钱);
  });

  it("2 历史变更里的文字函数：不给可见范围 = 一个钱数都没有；只给金额不给底价 = 没有底价那一行", () => {
    const 叫 = (id: string | null) => (id ? "某人" : null);
    const d = JSON.stringify({ 改前: { 结算金额: null, 币种: null, 已开票金额: null, 底价: null }, 改后: { 结算金额: 110000, 币种: "CNY", 已开票金额: 30000, 底价: 80000 } });
    expect(结算历史文({ action: "settle-fill", detail: d }, 叫).因).toEqual([]);
    const 无底价 = 结算历史文({ action: "settle-fill", detail: d }, 叫, { 金额: true, 底价: false }).因.join("；");
    expect(无底价).toContain("110,000");
    expect(无底价).not.toContain("底价");
    expect(结算历史文({ action: "settle-confirm", detail: JSON.stringify({ 改后: { 结算金额: 110000, 币种: "CNY" }, 固定了提成: true }) }, 叫).因).toEqual([]);
  });

  it("5 开着且订单阶段：负责人本人能填（提成卡摆框），没填时系统管理员能补；关着时只有负责人", async () => {
    await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: null } });
    expect(await 读卡(销售)).toMatchObject({ 能填底价: true, 本人填: { 币: "CNY" } });
    expect((await 读卡(管))!.能填底价).toBe(true);
    expect(await 读卡(管)).not.toHaveProperty("本人填");
    expect(await 读卡(财务)).not.toBeNull(); // 财务有提成卡（T-0723）；订单阶段底价仍走结算卡（读结算底价）
    await 开(false);
    expect((await 读卡(销售))!.能填底价).toBe(true);
  });

  it("6 已固定提成的币种用固定时记的底价币种（没记 = 项目币种），不跟现在的成交币种走", async () => {
    await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 80000, basePriceCurrency: "USD", fixedAt: 时(-5), fixedDeal: 20000, fixedBase: 15000, fixedRateBase: 2, fixedRatePremium: 30, fixedTotal: 1000 } });
    await prisma.project.update({ where: { id: 项目id }, data: { settleAmount: 110000, settleCurrency: "EUR", settleStatus: "已确认", settleConfirmedAt: 时(-9) } });
    expect((await 读卡(管))!.币种).toBe("USD");
    await prisma.entCommission.update({ where: { projectId: 项目id }, data: { basePriceCurrency: null } });
    expect((await 读卡(管))!.币种).toBe("CNY");
    // 没固定的：还是现在的成交币种
    await prisma.entCommission.update({ where: { projectId: 项目id }, data: { fixedAt: null, fixedDeal: null, fixedBase: null, fixedRateBase: null, fixedRatePremium: null, fixedTotal: null, basePriceCurrency: "EUR" } });
    expect((await 读卡(管))!.币种).toBe("EUR");
  });

  it("6 提成已固定：底价同值换币种也拒（不许改掉已固定行的底价币种）；同值同币种不算改", async () => {
    await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 80000, basePriceCurrency: "USD", fixedAt: 时(-5), fixedDeal: 20000, fixedBase: 80000, fixedRateBase: 2, fixedRatePremium: 30, fixedTotal: 1000 } });
    expect(await 填(财务, 20000, "CNY", { 底价: 80000 })).toEqual({ ok: false, error: 提成已固定不能改底价话 });
    expect(await 读提成()).toMatchObject({ basePrice: 80000, basePriceCurrency: "USD" });
    expect((await 填(财务, 20000, "USD", { 底价: 80000 })).ok).toBe(true);
    expect(await 读提成()).toMatchObject({ basePrice: 80000, basePriceCurrency: "USD", fixedTotal: 1000 });
  });

  it("7 确认要带上页面看到的结算金额和币种：对不上（金额、币种、没带）都拒并提示刷新，库里不动；对上了才确认", async () => {
    await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 80000, basePriceCurrency: "CNY" } });
    await 填(财务, 110000, "CNY");
    expect(await 确认(财务, 2, { 结算金额: 109999, 币种: "CNY" })).toEqual({ ok: false, error: 确认数对不上话 });
    expect(await 确认(财务, 2, { 结算金额: 110000, 币种: "USD" })).toEqual({ ok: false, error: 确认数对不上话 });
    expect(await 以(财务, () => 确认结算(财务, 项目id, undefined as never, 时(2)))).toEqual({ ok: false, error: 确认数对不上话 });
    expect(await 读项目()).toMatchObject({ settleStatus: "待确认", settleConfirmedAt: null });
    expect((await 读提成())!.fixedAt).toBeNull();
    expect(await 日志(["settle-confirm"])).toHaveLength(0);
    // 别人在页面打开之后改了金额：旧页面确认被拒
    await 填(管, 120000, "CNY", {}, 3);
    expect(await 确认(财务, 4, { 结算金额: 110000, 币种: "CNY" })).toEqual({ ok: false, error: 确认数对不上话 });
    expect(await 确认(财务, 4, { 结算金额: 120000, 币种: "cny" })).toMatchObject({ ok: true, 变了: true, 固定了提成: true });
    // 已确认之后：数对得上 = 没变；对不上 = 拒
    expect(await 确认(管, 5, { 结算金额: 120000, 币种: "CNY" })).toMatchObject({ ok: true, 变了: false });
    expect(await 确认(管, 5, { 结算金额: 110000, 币种: "CNY" })).toEqual({ ok: false, error: 确认数对不上话 });
  });

  it("8 撤销清掉被更正过的提成：另留一条只有系统管理员在操作日志里看得到的记录，写明原金额；没更正过的不留；客户历史变更里不出", async () => {
    await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 80000, basePriceCurrency: "CNY" } });
    await 填(财务); await 确认(财务);
    expect(await 撤销(管, "没更正过", 3)).toMatchObject({ ok: true, 退回提成: 1 });
    expect(await 日志([退回已更正提成动作])).toHaveLength(0);
    await 确认(财务, 4);
    const 算式 = (await 读提成())!.fixedTotal!;
    await prisma.entCommission.update({ where: { projectId: 项目id }, data: { fixedTotal: 5000.5 } }); // 总管理员更正过
    expect(await 撤销(管, "更正过的也退", 5)).toMatchObject({ ok: true, 退回提成: 1 });
    const 痕 = await 日志([退回已更正提成动作]);
    expect(痕).toHaveLength(1);
    expect(痕[0].summary).toContain("5,000.5");
    expect(JSON.parse(痕[0].detail!)).toMatchObject({ 原金额: 5000.5, 按算式: 算式 });
    expect((结算动作们 as readonly string[]).includes(退回已更正提成动作)).toBe(false);
    const 页 = JSON.stringify((await 项目历史页(项目id, (x) => x, null, { 金额: true, 底价: true })).行们);
    expect(页).not.toContain("5,000.5");
  });

  it("10 补底价提醒收件人：名单里不再是财务的人不收；开着时老订单批量移交 / 换人 / 领回不给财务刷提醒，关着照旧发新负责人", async () => {
    await setSetting(可标已开票键, [财务.id, 销管.id]); // 销管不是财务：名单里留着也不收
    invalidateSettingsCache();
    expect(await prisma.$transaction((tx) => 提醒补底价(tx, 项目id))).toBe(1);
    expect((await prisma.entNotice.findMany({ where: { dedupeKey: 补底价键(项目id) } })).map((x) => x.userId).sort()).toEqual([财务.id, 销售.id].sort());
    await prisma.entNotice.deleteMany();
    expect(await prisma.$transaction((tx) => 分到人补底价提醒(tx, [项目id]))).toBe(0);
    expect(await prisma.entNotice.count()).toBe(0);
    await 开(false);
    expect(await prisma.$transaction((tx) => 分到人补底价提醒(tx, [项目id]))).toBe(1);
    expect((await prisma.entNotice.findMany({ where: { dedupeKey: 补底价键(项目id) } })).map((x) => x.userId)).toEqual([销售.id]);
  });

  it("开关来回：开 → 确认固定 → 关（数据留着、读取忽略、写函数拒）→ 开（撤销照常）→ 关着赢单老规矩固定 → 再开：确认不动已固定的、撤销被拒", async () => {
    await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 80000, basePriceCurrency: "CNY" } });
    await 填(财务); await 确认(财务);
    expect((await 读提成())!.fixedAt!.getTime()).toBe(时(2).getTime());
    await 开(false);
    expect(await 撤销(管)).toEqual({ ok: false, error: 结算关着话 });
    expect(await 读项目()).toMatchObject({ settleStatus: "已确认", settleAmount: 110000 });
    expect((await 读卡(管))!.实际).toMatchObject({ 成交金额: 110000 }); // 已固定的不跟着开关变
    await 开(true);
    expect(await 撤销(管, "来回切后撤销", 6)).toMatchObject({ ok: true, 退回提成: 1 });
    await 开(false);
    expect(await prisma.$transaction((tx) => 固定实际提成(tx, 项目id, 时(30)))).toBe(true); // 关着：按合同金额老规矩固定
    expect(await 读提成()).toMatchObject({ fixedDeal: 120000 });
    await 开(true);
    expect(await 确认(财务, 31)).toMatchObject({ ok: true, 固定了提成: false, 没固定原因: 没固定原因.已固定 });
    expect(await 撤销(管, "确认前就固定了", 32)).toMatchObject({ ok: true, 退回提成: 0 });
    expect(await 读提成()).toMatchObject({ fixedDeal: 120000 });
  });
});

describe("七、67D 界面审查追加（确认带底价、撤销带确认时刻、结算底价叫法）", () => {
  it("1 确认带底价：甲看到底价 100、乙改成 200，甲点确认被拒，提成不按 200 固定；没填底价传 null，库里也空才对得上", async () => {
    await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 100, basePriceCurrency: "CNY" } });
    await 填(财务, 110000, "CNY");
    await prisma.entCommission.update({ where: { projectId: 项目id }, data: { basePrice: 200 } }); // 乙在甲打开页面之后改了底价
    expect(await 确认(财务, 2, { 结算金额: 110000, 币种: "CNY", 底价: 100 })).toEqual({ ok: false, error: 确认数对不上话 });
    expect(await 读项目()).toMatchObject({ settleStatus: "待确认", settleConfirmedAt: null });
    expect((await 读提成())!.fixedAt).toBeNull();
    // 页面传 null、库里有底价：也对不上；缺这一格（旧调用）也拒
    expect(await 确认(财务, 2, { 结算金额: 110000, 币种: "CNY", 底价: null })).toEqual({ ok: false, error: 确认数对不上话 });
    expect(await 以(财务, () => 确认结算(财务, 项目id, { 结算金额: 110000, 币种: "CNY" } as never, 时(2)))).toEqual({ ok: false, error: 确认数对不上话 });
    // 底价币种传了就比：库里是 CNY，页面说 USD 对不上
    expect(await 确认(财务, 2, { 结算金额: 110000, 币种: "CNY", 底价: 200, 底价币种: "USD" })).toEqual({ ok: false, error: 确认数对不上话 });
    expect(await 确认(财务, 3, { 结算金额: 110000, 币种: "CNY", 底价: 200, 底价币种: "cny" })).toMatchObject({ ok: true, 变了: true, 固定了提成: true });
    expect(await 读提成()).toMatchObject({ fixedBase: 200 });
  });

  it("1b 没填底价：页面传 null 对得上、确认后不固定；库里空而页面传了数 = 对不上", async () => {
    await 填(财务, 110000, "CNY");
    expect(await 确认(财务, 2, { 结算金额: 110000, 币种: "CNY", 底价: 100 })).toEqual({ ok: false, error: 确认数对不上话 });
    expect(await 确认(财务, 2, { 结算金额: 110000, 币种: "CNY", 底价: null })).toMatchObject({ ok: true, 变了: true, 固定了提成: false });
  });

  it("2 撤销带看到的确认时刻：不是库里现在这一次（别人撤了又重新确认）就拒并提示刷新；对得上才撤；没带也拒", async () => {
    await 填(财务); await 确认(财务, 2);
    const 旧页 = (await 读项目()).settleConfirmedAt!.getTime();
    expect(await 撤销(管, "甲撤", 3)).toMatchObject({ ok: true });
    await 确认(财务, 4); // 重新确认：时刻变了
    expect(await 撤销(管, "旧页面撤", 5, 旧页)).toEqual({ ok: false, error: 撤销确认对不上话 });
    expect(await 以(管, () => 撤销确认结算(管, 项目id, "没带", undefined as never, 时(5)))).toEqual({ ok: false, error: 撤销确认对不上话 });
    expect(await 读项目()).toMatchObject({ settleStatus: "已确认" });
    expect(await 撤销(管, "新页面撤", 6)).toMatchObject({ ok: true });
    // 已经不是已确认：照旧说没确认
    expect(await 撤销(管, "再撤", 7, 旧页)).toEqual({ ok: false, error: 没确认不能撤销话 });
  });

  it("3 开着且订单阶段叫「结算底价」，关着照旧「项目底价」", async () => {
    expect(订单底价谁填话).toContain("结算底价");
    expect(订单底价谁填话).not.toContain("项目底价");
    expect(await 补底价(财务, -1)).toMatchObject({ ok: false, error: "结算底价不能是负数" });
    expect(await 补底价(财务, 1.234)).toMatchObject({ ok: false, error: "结算底价最多两位小数" });
    await 开(false);
    expect(await 补底价(销售, -1)).toMatchObject({ ok: false, error: "项目底价不能是负数" });
  });

});

describe("八、67C 第三轮审后修", () => {
  const 读卡 = async (u: 人) => 读项目提成(u, await prisma.project.findUniqueOrThrow({ where: { id: 项目id } }), [], await 权限组织(), () => "某人", prisma);
  const 固定行 = (币: string | null, 总 = 1000) => ({ projectId: 项目id, basePrice: 80000, basePriceCurrency: 币, fixedAt: 时(-5), fixedDeal: 20000, fixedBase: 15000, fixedRateBase: 2, fixedRatePremium: 30, fixedTotal: 总 });

  it("2 开关关着：已固定提成的币种一律旧算法（跟现在的成交币种）：固定后合同币种改了、老数据没记底价币种两种都不变", async () => {
    await 开(false);
    await prisma.entCommission.create({ data: 固定行("USD") });
    await prisma.project.update({ where: { id: 项目id }, data: { settleAmount: 110000, settleCurrency: "EUR", settleStatus: "已确认", settleConfirmedAt: 时(-9) } });
    expect((await 读卡(管))!.币种).toBe("CNY"); // 合同币种；开着时才是固定时的 USD
    await prisma.project.update({ where: { id: 项目id }, data: { contractCurrency: "GBP" } }); // 固定后合同币种改了
    expect((await 读卡(管))!.币种).toBe("GBP");
    await prisma.entCommission.update({ where: { projectId: 项目id }, data: { basePriceCurrency: null } }); // 老数据没记底价币种
    expect((await 读卡(管))!.币种).toBe("GBP");
    await 开(true);
    expect((await 读卡(管))!.币种).toBe("CNY"); // 开着：没记 = 项目币种
  });

  it("3 撤销留痕的原金额币种取固定时的底价币种（没记 = 项目币种），不取项目币种；清已固定提成开着时同样、关着不变", async () => {
    await prisma.entCommission.create({ data: 固定行("USD", 5000.5) });
    await prisma.project.update({ where: { id: 项目id }, data: { settleAmount: 110000, settleCurrency: "USD", settleStatus: "已确认", settleConfirmedAt: 时(-9) } });
    expect(await 撤销(管, "更正过的也退", 5)).toMatchObject({ ok: true, 退回提成: 1 });
    const 痕 = await 日志([退回已更正提成动作]);
    expect(JSON.parse(痕[0].detail!).币种).toBe("USD");
    expect(痕[0].summary).not.toContain("¥");
    // 清已固定提成（退出订单）
    let 第几次 = 0;
    const 清 = async () => {
      第几次++;
      await prisma.entCommission.deleteMany({ where: { projectId: 项目id } });
      await prisma.entCommission.create({ data: 固定行("USD") });
      await prisma.$transaction((tx) => 节点变了的提成(tx, 项目id, { phase: "订单", node: "生产备货" }, { phase: "商机", node: "需求确认" }, { id: 管.id }, 时(10 * 第几次)));
      const 行 = await prisma.auditLog.findMany({ where: { entity: "Project", entityId: 项目id, action: "clear-commission" }, orderBy: { at: "desc" }, take: 1 });
      return JSON.parse(行[0].detail!).币种 as string;
    };
    expect(await 清()).toBe("USD");
    await 开(false);
    expect(await 清()).toBe("CNY");
  });

  it("5 补底价 0 一律拒：开着的订单阶段叫结算底价，关着叫项目底价（E-1540 第 4 条）", async () => {
    expect(await 补底价(财务, 0)).toEqual({ ok: false, error: 金额零话("结算底价") });
    expect(await 读提成()).toBeNull();
    await 开(false);
    expect(await 补底价(销售, 0)).toEqual({ ok: false, error: 金额零话("项目底价") });
    expect(await 读提成()).toBeNull();
  });

  it("6 提成卡多给「成交币种」= 现在的成交币种（已固定时 币种 是固定时的，成交币种仍跟现在走）", async () => {
    await prisma.entCommission.create({ data: 固定行("USD") });
    await prisma.project.update({ where: { id: 项目id }, data: { settleAmount: 110000, settleCurrency: "EUR", settleStatus: "已确认", settleConfirmedAt: 时(-9) } });
    expect(await 读卡(管)).toMatchObject({ 币种: "USD", 成交币种: "EUR" });
  });

  it("8 进了公海仍带结算记录的项目：各角色在历史变更里的结算钱数——原负责人（回避期内）一个钱数都不出；其他人和订单详情同一把尺；只读创建人仍不出", async () => {
    await 填(财务, 110000, "CNY", { 已开票金额: 30000, 底价: 80000 });
    await prisma.project.update({ where: { id: 项目id }, data: { pooledAt: 时(0), ownerId: "", poolPrevOwnerId: 销售.id } });
    const 看 = (u: 人) => 以(u, () => 项目结算可见(u as never, 项目id));
    expect(await 看(销售)).toEqual({ 金额: false, 底价: false }); // 原负责人：详情都看不到
    expect(await 看(管)).toEqual({ 金额: true, 底价: true });
    expect(await 看(财务)).toEqual({ 金额: true, 底价: true });
    expect((await 看(销管)).底价).toBe(false); // 公海里的项目没有「负责人」，销售管理不是能看提成的人
    expect((await 看(教练)).底价).toBe(false);
    expect((await 看(无角色)).底价).toBe(false);
  });
  it("9 老数据：进了公海、poolPrevOwnerId 空而 ownerId 还留着原负责人 → 原负责人同样一个钱数都不出（走 读项目历史 整条入口）；销售管理 / 教练 / 没设角色按详情同一把尺", async () => {
    await 填(财务, 110000, "CNY", { 已开票金额: 30000, 底价: 80000 });
    await prisma.project.update({ where: { id: 项目id }, data: { pooledAt: 时(0), ownerId: 销售.id, poolPrevOwnerId: null } });
    const 钱串 = /110,?000|30,?000|80,?000/;
    const 页 = async (u: 人) => 以(u, () => 读项目历史(客户id, 项目id));
    const 可见 = async (u: 人) => 以(u, () => 项目结算可见(u as never, 项目id));
    // 原负责人：挡着（入口拒或页里没有钱数，两种都算没漏）；钱数判定全 false
    expect(await 可见(销售)).toEqual({ 金额: false, 底价: false });
    const r销售 = await 页(销售);
    if (r销售.ok) expect(JSON.stringify(r销售)).not.toMatch(钱串);
    // 对照：系统管理员金额、底价都在；其余角色入口给什么就和 项目结算可见 一致（入口出钱 ⇔ 金额 true）
    expect(await 可见(管)).toEqual({ 金额: true, 底价: true });
    const r管 = await 页(管);
    expect(r管.ok).toBe(true);
    for (const u of [销管, 教练, 无角色]) {
      const k = await 可见(u);
      const r = await 页(u);
      if (r.ok) expect(钱串.test(JSON.stringify(r)), u.name).toBe(k.金额);
      expect(k.底价, u.name).toBe(false);
      expect([u.name, k.金额, r.ok], "金额可见；入口只有教练进得去（销管 / 没设角色在公海项目上进不了客户页项目区）").toEqual([u.name, true, u === 教练]);
    }
  });
});

describe("九、确认后改已开票金额（1213A 67 审后修 1）", () => {
  const 改 = (u: 人, 新: number | null, 看?: { 已开票金额: number | null; 结算金额: number | null } | null, 分 = 10, 因: string | null = "按客户新发票核对") =>
    以(u, () => 改已开票金额(u, 项目id, 新, 看 === null ? undefined : (看 ?? { 已开票金额: null, 结算金额: 110000 }), 因 === null ? undefined : 因, 时(分)));
  const 确认好 = async () => { await 填(财务); await 确认(财务); };

  it("已确认后财务改成功：只动已开票金额，状态 / 确认人 / 确认时刻 / 结算金额 / 提成都不变；留痕写旧值新值", async () => {
    await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 80000, basePriceCurrency: "CNY" } });
    await 填(财务); await 确认(财务);
    const 前 = await 读项目(), 提成前 = await 读提成();
    expect(提成前?.fixedAt).not.toBeNull();
    expect(await 改(财务, 30000)).toMatchObject({ ok: true, 变了: true, 状态: "已确认", name: "编造订单一" });
    expect({ ...(await 读项目()), updatedAt: 0 }).toEqual({ ...前, updatedAt: 0, invoicedAmount: 30000 }); // 最近更新时刻会跟着变，其余一格不动
    expect(await 读提成()).toEqual(提成前);
    const 痕 = await 日志(["settle-invoiced"]);
    expect(痕).toHaveLength(1);
    expect(痕[0]).toMatchObject({ userId: 财务.id, userName: "测试财务甲" });
    expect(JSON.parse(痕[0].detail!)).toMatchObject({ 改前: { 已开票金额: null }, 改后: { 已开票金额: 30000 }, 负责人: 销售.id });
    // 分次开票：再改一次，看到的是上一次的值；同值 = 没变、不重复留痕；null 清空
    expect(await 改(财务, 50000, { 已开票金额: 30000, 结算金额: 110000 }, 11)).toMatchObject({ ok: true, 变了: true });
    expect(await 改(财务, 50000, { 已开票金额: 50000, 结算金额: 110000 }, 12)).toMatchObject({ ok: true, 变了: false });
    expect(await 日志(["settle-invoiced"])).toHaveLength(2);
    expect(await 改(管, null, { 已开票金额: 50000, 结算金额: 110000 }, 13)).toMatchObject({ ok: true, 变了: true });
    expect((await 读项目()).invoicedAmount).toBeNull();
    expect((await 读项目()).settleStatus).toBe("已确认");
    // 日志也在「结算动作们」里：历史变更按它列
    expect([...结算动作们]).toContain("settle-invoiced");
  });

  it("1215A-01 确认后改 / 清空已开票金额必须写原因：没写（空、纯空白、不传）被拒、金额不变、不留痕；超 200 字拒", async () => {
    await 确认好();
    await 改(财务, 30000);
    const 前 = await 读项目();
    for (const 因 of ["", "   ", "\n\t", null]) {
      expect(await 改(财务, 50000, { 已开票金额: 30000, 结算金额: 110000 }, 11, 因), String(因)).toEqual({ ok: false, error: 改开票要原因话 });
      expect(await 改(管, null, { 已开票金额: 30000, 结算金额: 110000 }, 11, 因), `清空 ${String(因)}`).toEqual({ ok: false, error: 改开票要原因话 });
    }
    expect(await 改(财务, 50000, { 已开票金额: 30000, 结算金额: 110000 }, 11, "字".repeat(201))).toEqual({ ok: false, error: 改开票原因太长话 });
    expect(await 改(财务, 50000, { 已开票金额: 30000, 结算金额: 110000 }, 11, "字".repeat(200))).toMatchObject({ ok: true, 变了: true });
    expect((await 读项目()).invoicedAmount).toBe(50000);
    expect(前.invoicedAmount).toBe(30000);
    expect(await 日志(["settle-invoiced"])).toHaveLength(2);
  });

  it("1215A-01 有原因写成：留痕 detail.原因（trim 后）和 summary 里都有；清空同样；历史变更文字带「原因：」", async () => {
    await 确认好();
    expect(await 改(财务, 30000, undefined, 10, "  首张发票已开  ")).toMatchObject({ ok: true, 变了: true });
    expect(await 改(管, null, { 已开票金额: 30000, 结算金额: 110000 }, 11, "发票作废重开")).toMatchObject({ ok: true, 变了: true });
    expect((await 读项目()).invoicedAmount).toBeNull();
    const 痕 = await 日志(["settle-invoiced"]);
    expect(痕).toHaveLength(2);
    const 详 = 痕.map((x) => JSON.parse(x.detail!));
    expect(详.map((d) => d.原因).sort()).toEqual(["发票作废重开", "首张发票已开"]);
    expect(痕.find((x) => x.userId === 管.id)!.summary).toContain("原因：发票作废重开");
    expect(结算历史文({ action: "settle-invoiced", detail: JSON.stringify({ 改前: { 已开票金额: 30000 }, 改后: { 已开票金额: null }, 原因: "发票作废重开" }) }, () => null, { 金额: true, 底价: false }).因).toContain("原因：发票作废重开");
    // 同值：变了 = false、不重复留痕
    expect(await 改(管, null, { 已开票金额: null, 结算金额: 110000 }, 12, "没变")).toMatchObject({ ok: true, 变了: false });
    expect(await 日志(["settle-invoiced"])).toHaveLength(2);
  });

  it("1215A-01 没确认（没填 / 待确认）：照旧走填结算，已开票金额不要原因；改已开票金额入口先回「没确认」，不查原因", async () => {
    expect(await 改(财务, 1000, null, 10, "")).toEqual({ ok: false, error: 没确认不能改开票话 });
    await 填(财务);
    expect(await 改(财务, 1000, null, 10, "")).toEqual({ ok: false, error: 没确认不能改开票话 });
    const r = await 以(财务, () => 填结算(财务, 项目id, { 结算金额: 110000, 币种: "CNY", 已开票金额: 20000, 看到的: { 结算金额: 110000, 币种: "CNY", 底价: null, 底价币种: null, 已开票金额: null } }, 时(11)));
    expect(r).toMatchObject({ ok: true, 变了: true });
    expect((await 读项目()).invoicedAmount).toBe(20000);
    expect(await 日志(["settle-invoiced"])).toHaveLength(0);
  });

  it("1215A-01 两人同时改已开票金额（同一份页面数）：只一个成，另一个回「对不上」；以先写成的为准，只一条留痕，原因是成功那位的", async () => {
    await 确认好();
    const 看 = { 已开票金额: null, 结算金额: 110000 };
    const [甲, 乙] = await Promise.all([改(财务, 30000, 看, 10, "甲的原因"), 改(管, 40000, 看, 11, "乙的原因")]);
    expect([甲.ok, 乙.ok].sort()).toEqual([false, true]);
    const 败 = 甲.ok ? 乙 : 甲;
    expect(败).toEqual({ ok: false, error: 填数对不上话 });
    const 库 = (await 读项目()).invoicedAmount;
    const 痕 = await 日志(["settle-invoiced"]);
    expect(痕).toHaveLength(1);
    const d = JSON.parse(痕[0].detail!);
    expect([[30000, "甲的原因"], [40000, "乙的原因"]]).toContainEqual([库, d.原因]);
    expect(d.改后.已开票金额).toBe(库);
  });

  it("历史迁移直接确认的（确认人空、已开票金额空）、提成上线前已固定的：照样能填已开票金额，状态和提成不动，撤销能撤、提成不动", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { settleAmount: 100000, settleCurrency: "CNY", settleStatus: "已确认", settleSource: "历史迁移", settleConfirmedAt: 时(-50) } });
    await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 80000, fixedAt: 时(-100), fixedDeal: 100000, fixedBase: 80000, fixedRateBase: 2, fixedRatePremium: 30, fixedTotal: 9000 } });
    const 前 = await 读项目(), 提成前 = await 读提成();
    expect(await 改(财务, 40000, { 已开票金额: null, 结算金额: 100000 })).toMatchObject({ ok: true, 变了: true, 状态: "已确认" });
    expect({ ...(await 读项目()), updatedAt: 0 }).toEqual({ ...前, updatedAt: 0, invoicedAmount: 40000 });
    expect(await 读提成()).toEqual(提成前);
    expect(await 撤销(管)).toMatchObject({ ok: true, 退回提成: 0 });
  });

  it("销售、销管、条线、教练、只读、没设角色都拒（话 = 不能填结算话），库里不动、没有留痕", async () => {
    await 确认好();
    for (const u of [销售, 销管, 条线, 只读, 教练, 无角色]) expect(await 改(u, 1000), u.name).toEqual({ ok: false, error: 不能填结算话 });
    expect((await 读项目()).invoicedAmount).toBeNull();
    expect(await 日志(["settle-invoiced"])).toHaveLength(0);
  });

  it("旧页面的数被拒（别人刚改过已开票金额或结算金额）；看到的格式不对也拒；库里不动", async () => {
    await 确认好();
    await 改(财务, 30000);
    expect(await 改(财务, 40000, { 已开票金额: null, 结算金额: 110000 })).toEqual({ ok: false, error: 填数对不上话 });
    expect(await 改(财务, 40000, { 已开票金额: 30000, 结算金额: 99 })).toEqual({ ok: false, error: 填数对不上话 });
    expect(await 以(财务, () => 改已开票金额(财务, 项目id, 40000, { 已开票金额: Number.NaN, 结算金额: 110000 }, "核对", 时(11)))).toEqual({ ok: false, error: 填数对不上话 });
    expect(await 以(财务, () => 改已开票金额(财务, 项目id, 40000, "坏的" as never, "核对", 时(11)))).toEqual({ ok: false, error: 填数对不上话 });
    expect((await 读项目()).invoicedAmount).toBe(30000);
    expect(await 日志(["settle-invoiced"])).toHaveLength(1);
  });

  it("开关关着拒；没确认的（没填 / 待确认）拒并指去「填结算」；负数 / 0 / 三位小数 / 非数字拒", async () => {
    expect(await 改(财务, 1000, null)).toEqual({ ok: false, error: 没确认不能改开票话 });
    await 填(财务);
    expect(await 改(财务, 1000, null)).toEqual({ ok: false, error: 没确认不能改开票话 });
    await 确认(财务);
    expect(await 改(财务, -1, null)).toEqual({ ok: false, error: 金额负数话("已开票金额") });
    expect(await 改(财务, 0, null)).toEqual({ ok: false, error: 金额零话("已开票金额") });
    expect(await 改(财务, 1.005, null)).toEqual({ ok: false, error: 小数位话("已开票金额") });
    expect((await 改(财务, Number.NaN, null)).ok).toBe(false);
    await 开(false);
    expect(await 改(财务, 1000, null)).toEqual({ ok: false, error: 结算关着话 });
    await 开(true);
    expect((await 读项目()).invoicedAmount).toBeNull();
    expect(await 日志(["settle-invoiced"])).toHaveLength(0);
  });

  it("异常状态 / 非订单阶段的项目拒", async () => {
    await 确认好();
    await prisma.project.update({ where: { id: 项目id }, data: { result: "异常状态" } });
    expect(await 改(财务, 1000, null)).toEqual({ ok: false, error: 异常项目话 });
    await prisma.project.update({ where: { id: 项目id }, data: { result: null, phase: "商机", node: "方案敲定" } });
    expect(await 改(财务, 1000, null)).toEqual({ ok: false, error: 不是订单话 });
  });

  it("历史变更里的文字：有看钱的权限才写金额；动作名在操作日志叫法表里", async () => {
    const 叫 = () => "某人";
    const d = JSON.stringify({ 改前: { 已开票金额: 1000 }, 改后: { 已开票金额: 3000 }, 负责人: "x" });
    expect(结算历史文({ action: "settle-invoiced", detail: d }, 叫, { 金额: true, 底价: false })).toMatchObject({ 文: "改已开票金额", 因: ["已开票金额 1,000 → 3,000", "负责人 某人"] });
    expect(结算历史文({ action: "settle-invoiced", detail: d }, 叫).因).toEqual(["负责人 某人"]);
  });
});
