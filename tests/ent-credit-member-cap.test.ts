/**
 * 二阶段 8.2：成员月点数上限。
 * 默认不限；设了的人本月已用（账本现算）到上限就挡，不扣点、记审计；别人不受影响；北京自然月；改上限留痕；企业总池先判。
 * 时钟：账本行的 createdAt 是库引擎写的真实时刻（假 Date 管不到），所以用真实现在所在的北京月；
 * 跨月靠两招：把账本行的 createdAt 挪到月初前 1 毫秒 / 月初当刻，和把假 Date 拨到 35 天后（只拨 Date）；期望值跟着输入算，不写日历日期。
 * 用户 id 编造；授权状态直接注入。每条结尾对账。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 单笔上限, 入账, 余额, 对账, 北京本月零点, 本月已用点数 } from "@/lib/enterprise/credit";
import { 计量调用, 计量回执, 本月点数用完错, 点数不足错, 请求号错, 转写前判月上限, 漏记统计, 清漏记统计, 清授权缓存 } from "@/lib/enterprise/credit-meter";
import { 改月上限, 读月上限们, 取月上限, 月上限键, 规整月上限 } from "@/lib/enterprise/credit-cap";
import { setSetting } from "@/lib/settings";
import { 设成员月上限Action } from "@/app/(app)/settings/credit-cap-actions";
import type { 授权, 授权状态 } from "@/lib/license";

const 日 = 86_400_000;
const 真今 = Date.now();
const 基 = (改: Partial<授权> = {}): 授权 => ({ 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: 1000, 点数只记账: false, 启用功能: ["*"], 签发时间: "2000-12-01T00:00:00Z", ...改 });
const 有效 = (改: Partial<授权> = {}): 授权状态 => ({ 状态: "有效", 授权: 基(改) });
const 状态 = () => 有效();
const 参数 = (授权状态: 授权状态, 用户 = "u1", 点 = 5) => ({ 入口: "ai-test", 用户, 预估点数: 点, 授权状态 });
const 用掉 = (s: 授权状态, n: number, 用户 = "u1") => 计量调用(参数(s, 用户, Math.max(n, 1)), async () => "ok", () => n);
const 操作人 = { id: "admin1", name: "管理" };
const 设 = (成员: string, 新值: number | null) => 改月上限({ 操作人, 成员: { id: 成员, name: `名-${成员}` }, 新值 });

let 月初: Date;
beforeEach(async () => {
  月初 = 北京本月零点(new Date(真今));
  await resetDb();
  invalidateSettingsCache();
  清授权缓存();
});
afterEach(async () => {
  vi.useRealTimers();
  const r = await 对账();
  expect(r, JSON.stringify(r)).toMatchObject({ 成立: true });
  vi.unstubAllEnvs();
  忘掉企业版范围();
});
afterAll(async () => { await prisma.$disconnect(); });

describe("北京自然月", () => {
  it("月初零点：北京固定 UTC+8，月初前 1 毫秒属上个月；不看宿主时区", () => {
    const a = 北京本月零点(new Date(月初.getTime() - 1));
    const b = 北京本月零点(月初);
    const c = 北京本月零点(new Date(月初.getTime() + 20 * 日));
    expect(b.getTime()).toBe(月初.getTime());
    expect(c.getTime()).toBe(月初.getTime());
    expect(a.getTime()).toBeLessThan(月初.getTime());
    // 北京月初零点 = 前一天 UTC 16:00
    expect(月初.getUTCHours()).toBe(16);
    expect(月初.getUTCMinutes()).toBe(0);
    expect(new Date(月初.getTime() + 8 * 3600e3).getUTCDate()).toBe(1);
  });
  it("规整月上限：空 = 不限；0、负数、小数、非数字不合法", () => {
    expect(规整月上限(null)).toBeNull();
    expect(规整月上限("")).toBeNull();
    expect(规整月上限(30)).toBe(30);
    expect(规整月上限("30")).toBe(30);
    expect(规整月上限(单笔上限)).toBe(单笔上限);
    for (const v of [0, -1, 1.5, "abc", Number.NaN, 单笔上限 + 1]) expect(规整月上限(v)).toBe("非法");
  });
});

describe("计量前判定", () => {
  it("没设上限（默认）：用多少都不拦，不多记审计，老行为不变", async () => {
    await 入账({ 点数: 500, 来源: "月额" });
    await 用掉(状态(), 300);
    expect(await 用掉(状态(), 10)).toBe("ok");
    expect(await 取月上限("u1")).toBeNull();
    expect(await prisma.auditLog.count({ where: { action: "credit_member_cap" } })).toBe(0);
  });

  it("没到：已用 29 < 30 还能再用", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    await 设("u1", 30);
    await 用掉(状态(), 29);
    expect(await 本月已用点数("u1")).toBe(29);
    expect(await 用掉(状态(), 1)).toBe("ok");
  });

  it("刚好到上限：下一次被挡，fn 不跑、不冻结、余额不动、记一条审计、文案对", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    await 设("u1", 30);
    await 用掉(状态(), 30);
    let 跑 = 0;
    const 前 = await prisma.entCreditHold.count();
    await expect(计量调用(参数(状态()), async () => (跑++, "ok"))).rejects.toBeInstanceOf(本月点数用完错);
    expect(跑).toBe(0);
    expect(await prisma.entCreditHold.count()).toBe(前);
    expect(await 余额()).toBe(70);
    const 审 = await prisma.auditLog.findMany({ where: { action: "credit_member_cap" } });
    expect(审).toHaveLength(1);
    expect(JSON.parse(审[0].detail as string)).toMatchObject({ 入口: "ai-test", 已用: 30, 上限: 30 });
    const 回 = await 计量回执(计量调用(参数(状态()), async () => ({ ok: true as const })));
    expect(回).toEqual({ ok: false, error: "本月点数已用到上限，请找管理员调整" });
  });

  it("超上限：一次结算超到 35，之后被挡", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    await 设("u1", 30);
    await 用掉(状态(), 35);
    expect(await 本月已用点数("u1")).toBe(35);
    await expect(用掉(状态(), 1)).rejects.toBeInstanceOf(本月点数用完错);
  });

  it("别人不受影响：u1 到上限被挡，u2（没设）和 u3（设了更高）照常用", async () => {
    await 入账({ 点数: 200, 来源: "月额" });
    await 设("u1", 10);
    await 设("u3", 100);
    await 用掉(状态(), 10);
    await expect(用掉(状态(), 1)).rejects.toBeInstanceOf(本月点数用完错);
    expect(await 用掉(状态(), 50, "u2")).toBe("ok");
    expect(await 用掉(状态(), 50, "u3")).toBe("ok");
    expect(await 用掉(状态(), 1, "u2")).toBe("ok");
  });

  it("在途冻结也算：u1 一笔冻结中 10 点，第二笔被挡", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    await 设("u1", 10);
    let 放: () => void = () => {};
    const 闸 = new Promise<void>((r) => (放 = r));
    const 第一笔 = 计量调用(参数(状态(), "u1", 10), async () => (await 闸, "ok"), () => 10);
    for (let i = 0; i < 50 && (await prisma.entCreditHold.count()) === 0; i++) await new Promise((r) => setTimeout(r, 20));
    await expect(用掉(状态(), 1)).rejects.toBeInstanceOf(本月点数用完错);
    放();
    await 第一笔;
  });

  it("退回的不算：失败全退后本月已用 0，还能用", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    await 设("u1", 10);
    await expect(计量调用(参数(状态(), "u1", 10), async () => { throw new Error("模型挂了"); })).rejects.toThrow("模型挂了");
    expect(await 本月已用点数("u1")).toBe(0);
    expect(await 用掉(状态(), 5)).toBe("ok");
  });

  it("跨月：上月月底的结算不算本月；月初当刻的算；假时钟走到下个月也重新起算", async () => {
    await 入账({ 点数: 200, 来源: "月额" });
    await 设("u1", 20);
    await 用掉(状态(), 20);
    await expect(用掉(状态(), 1)).rejects.toBeInstanceOf(本月点数用完错);
    await prisma.entCreditSettle.updateMany({ data: { createdAt: new Date(月初.getTime() - 1) } });
    expect(await 本月已用点数("u1")).toBe(0);
    expect(await 用掉(状态(), 1)).toBe("ok");
    await prisma.entCreditSettle.updateMany({ where: { points: 20 }, data: { createdAt: 月初 } });
    expect(await 本月已用点数("u1")).toBe(21);
    await expect(用掉(状态(), 1)).rejects.toBeInstanceOf(本月点数用完错);
    // 时钟走到下个月：北京本月零点变了，上月的账不再算
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(月初.getTime() + 35 * 日));
    expect(北京本月零点().getTime()).toBeGreaterThan(月初.getTime());
    expect(await 本月已用点数("u1")).toBe(0);
    expect(await 用掉(状态(), 1)).toBe("ok");
  });

  it("总池先判：池子不够报「点数不足」，不报成员上限；池子够、成员到上限才报上限", async () => {
    await 入账({ 点数: 3, 来源: "月额" });
    await 设("u1", 3);
    await 用掉(状态(), 3);
    expect(await 余额()).toBe(0);
    // 成员已到上限 + 池子空：先报池子
    await expect(计量调用(参数(状态(), "u1", 5), async () => "ok")).rejects.toBeInstanceOf(点数不足错);
    expect(await prisma.auditLog.count({ where: { action: "credit_member_cap" } })).toBe(0);
    await 入账({ 点数: 50, 来源: "月额" });
    await expect(计量调用(参数(状态(), "u1", 5), async () => "ok")).rejects.toBeInstanceOf(本月点数用完错);
  });

  it("只记账模式：和日上限对齐，不挡；到上限后每次放行并记一笔审计「超月上限（只记账未拦）」，没设的人无审计", async () => {
    const 记 = 有效({ 点数月额: null, 点数只记账: true });
    await 设("u1", 10);
    await 用掉(记, 10);
    expect(await prisma.auditLog.count({ where: { action: "credit_member_cap" } })).toBe(0);
    expect(await 用掉(记, 3)).toBe("ok");
    expect(await 本月已用点数("u1")).toBe(13);
    const 审 = await prisma.auditLog.findMany({ where: { action: "credit_member_cap" } });
    expect(审).toHaveLength(1);
    expect(审[0].summary).toContain("超月上限（只记账未拦）");
    expect(JSON.parse(审[0].detail as string)).toMatchObject({ 已用: 10, 上限: 10, 只记账: true });
    expect(await 用掉(记, 500, "u2")).toBe("ok");
    expect(await prisma.auditLog.count({ where: { action: "credit_member_cap" } })).toBe(1);
  });

  it("同一请求号重复进来：先记一笔推到上限，再同号记一次——不抛、不新增漏记、不新增拦截审计", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    await 设("u1", 10);
    清漏记统计();
    const 带号 = { ...参数(状态(), "u1", 10), 请求号: "req-dup-1", 重复时: () => "dup" as const };
    expect(await 计量调用(带号, async () => "ok", () => 10)).toBe("ok");
    expect(await 本月已用点数("u1")).toBe(10);
    // 同号再来（已收口）：交给冻结里现成的去重 → 请求号错，不是月上限错
    await expect(计量调用(带号, async () => "ok", () => 10)).rejects.toBeInstanceOf(请求号错);
    expect(漏记统计().次数).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: { in: ["credit_member_cap", "credit_leak"] } } })).toBe(0);
    // 换新号才被月上限挡
    await expect(计量调用({ ...带号, 请求号: "req-dup-2" }, async () => "ok")).rejects.toBeInstanceOf(本月点数用完错);
  });

  it("读上限出错：放行并记「上限没判」漏记（不混进「冻结没成」）", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    清漏记统计();
    const spy = vi.spyOn(await import("@/lib/enterprise/credit-cap"), "取月上限").mockRejectedValueOnce(new Error("库挂了"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(await 用掉(状态(), 3)).toBe("ok");
      expect(漏记统计().最近).toMatchObject({ 类型: "上限没判" });
    } finally {
      spy.mockRestore();
      warn.mockRestore();
    }
  });

  it("转写前判月上限：到上限抛错并记审计；没到 / 没设 / 只记账 / 没授权都放行", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    await 设("u1", 10);
    await 转写前判月上限("u1", 状态());
    await 用掉(状态(), 10);
    await expect(转写前判月上限("u1", 状态())).rejects.toBeInstanceOf(本月点数用完错);
    expect(await prisma.auditLog.count({ where: { action: "credit_member_cap" } })).toBe(1);
    await 转写前判月上限("u2", 状态());
    await 转写前判月上限("u1", 有效({ 点数月额: null, 点数只记账: true }));
    await 转写前判月上限("u1", { 状态: "缺失" } as 授权状态);
  });

  it("没有计量授权（c2 现状）：设了上限也不判、不查账", async () => {
    await 设("u1", 1);
    const 无: 授权状态 = { 状态: "缺失" } as 授权状态;
    expect(await 计量调用({ 入口: "ai-test", 用户: "u1", 预估点数: 5, 授权状态: 无 }, async () => "ok")).toBe("ok");
    expect(await prisma.entCreditHold.count()).toBe(0);
  });

  it("账本里本月已用走索引现算：只汇总 u1 的行，不混别人", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    await 用掉(状态(), 7, "u1");
    await 用掉(状态(), 9, "u2");
    expect(await 本月已用点数("u1")).toBe(7);
    expect(await 本月已用点数("u2")).toBe(9);
  });
});

describe("存取和留痕", () => {
  it("改上限留痕：谁、旧值、新值；清回不限也留；新旧一样不重复记", async () => {
    await 设("u1", 30);
    await 设("u1", 50);
    expect(await 设("u1", 50)).toMatchObject({ 变了: false });
    await 设("u1", null);
    const 审 = await prisma.auditLog.findMany({ where: { entityId: 月上限键 }, orderBy: { at: "asc" } });
    expect(审).toHaveLength(3);
    expect(审.map((a) => JSON.parse(a.detail as string))).toEqual([
      { 成员id: "u1", 旧值: null, 新值: 30 },
      { 成员id: "u1", 旧值: 30, 新值: 50 },
      { 成员id: "u1", 旧值: 50, 新值: null },
    ]);
    expect(审[0].userId).toBe(操作人.id);
    expect(await 读月上限们()).toEqual({});
  });
  it("两位管理员几乎同时改不同成员：都保住（事务内读改写，不丢更新）", async () => {
    await Promise.all([设("a", 10), 设("b", 20), 设("c", 30)]);
    invalidateSettingsCache();
    expect(await 读月上限们()).toEqual({ a: 10, b: 20, c: 30 });
  });
  it("非法值拒绝；库里手写进去的坏值当不限", async () => {
    await expect(设("u1", 0)).rejects.toThrow();
    await setSetting(月上限键, { a: 5, b: -3, c: "x", d: 2.5 });
    invalidateSettingsCache();
    expect(await 读月上限们()).toEqual({ a: 5 });
    expect(await 取月上限("b")).toBeNull();
  });
});

describe("设置页动作 设成员月上限Action：按角色", () => {
  async function 建(email: string, 角色?: string) {
    const u = await prisma.user.create({ data: { email, name: email, title: "", role: 角色 === "director" ? "ADMIN" : "SALES", password: "x" } });
    if (角色) await prisma.entMember.create({ data: { userId: u.id, bizRole: 角色 } });
    return u;
  }
  const 当 = (u: { id: string; role: string }) => { mocks.user = { ...mocks.user, id: u.id, role: u.role, name: u.id }; };
  beforeEach(() => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    invalidateSettingsCache();
    忘掉企业版范围();
  });

  it("系统管理员勾了「不管设置」：拒绝且不留痕", async () => {
    const 总 = await 建("boss2", "director");
    const 销 = await 建("sale2", "sales");
    await prisma.entMember.update({ where: { userId: 总.id }, data: { noSettings: true } });
    忘掉企业版范围();
    当(总);
    expect(await 设成员月上限Action(销.id, 40)).toMatchObject({ ok: false, error: expect.stringContaining("系统管理员") });
    expect(await 读月上限们()).toEqual({});
    expect(await prisma.auditLog.count({ where: { entityId: 月上限键 } })).toBe(0);
  });

  it("系统管理员（总管理）能设、能清；销售、销售管理、管理员改不了且不留痕", async () => {
    const 总 = await 建("boss", "director");
    const 管 = await 建("adm", "admin");
    const 销管 = await 建("mgr", "sales_mgr");
    const 销 = await 建("sale", "sales");
    for (const 人 of [销, 销管, 管]) {
      当(人);
      expect(await 设成员月上限Action(销.id, 40)).toMatchObject({ ok: false, error: expect.stringContaining("系统管理员") });
    }
    expect(await 读月上限们()).toEqual({});
    expect(await prisma.auditLog.count({ where: { entityId: 月上限键 } })).toBe(0);
    当(总);
    expect(await 设成员月上限Action(销.id, 40)).toMatchObject({ ok: true, 旧值: null, 新值: 40 });
    expect(await 取月上限(销.id)).toBe(40);
    expect(await 设成员月上限Action(销.id, "")).toMatchObject({ ok: true, 旧值: 40, 新值: null });
    expect(await 设成员月上限Action(销.id, 0)).toMatchObject({ ok: false });
    expect(await 设成员月上限Action("不存在", 5)).toMatchObject({ ok: false });
    const 审 = await prisma.auditLog.findMany({ where: { entityId: 月上限键 } });
    expect(审).toHaveLength(2);
    expect(审.every((a) => a.userId === 总.id)).toBe(true);
  });
});
