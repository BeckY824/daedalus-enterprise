/**
 * 1214A-cold 返工：沉睡客户的项目照发照出（E-989）、换负责人 / 公海领取按客户钟同一套归零、按项目动静日认三选一轮次、可改 1 / 2 / 3 / 4 / 5 / 8。
 * 时间全部由注入的固定时钟推出（固定基准日 + 相对天数），不写日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { beijingDay } from "@/lib/business-clock";
import { 读冷项目们, 客户页要标冷 } from "@/lib/enterprise/tri-state-detail";
import { 加天 } from "@/lib/enterprise/tri-state";
import { 读组织 } from "@/lib/enterprise/org";
import { 默认组织规则, 默认三态规则, type 组织规则 } from "@/lib/project/org-rules";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 注入开关读取 } from "@/lib/capability";
import { 冷项目新口径开关, 冷项目客户条件, 冷项目认的客户钟 } from "@/lib/enterprise/cold-days";
import { 放弃转理由, 系统 } from "@/lib/project/timeout";
import { 冷项目分档, 冷项目行文字, 首坎漏补, 新口径冷行们 } from "@/lib/enterprise/cold-project-remind";
import { 读三选一卡, 本轮三选一 } from "@/lib/enterprise/cold-choice";
import { 读冷项目列表 } from "@/lib/enterprise/cold-choice-list";
import { 汇总文字 } from "@/lib/enterprise/tri-state-notice";
import { 生效组织规则 } from "@/lib/project/org-rules-store";

const 基 = 加天(beijingDay(new Date(0)), 40000);
const 日 = (n: number) => 加天(基, n);
const 时 = (n: number, hm = "10:00") => new Date(`${日(n)}T${hm}:00+08:00`);
// 客户那套故意写得很长：本文件只看项目自己的节奏，不让客户同日进公海挡住
const 套 = { 沉睡: 90, 待回收: 200, 进公海: 20 };
const 规则: 组织规则 = { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 基 }, 三态: { ...默认三态规则, 开: true, 内贸: 套, 外贸: 套 } };

let 乙: string, 甲: string, 客户: string, 项目: string, 还原: (() => void) | null;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(时(0));
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  乙 = (await prisma.user.create({ data: { email: "b", name: "乙", title: "", role: "SALES", password: "x" } })).id;
  甲 = (await prisma.user.create({ data: { email: "a", name: "甲", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: 乙, bizRole: "sales", line: "内贸", managerId: 甲 } });
  await prisma.entMember.create({ data: { userId: 甲, bizRole: "sales_mgr", line: "内贸" } });
  客户 = (await prisma.customer.create({ data: { name: "测试客户", phone: "13800000001", salesOwnerId: 乙, createdAt: 时(-10) } })).id;
  项目 = (await prisma.project.create({ data: { name: "线索", customerId: 客户, ownerId: 乙, creatorId: 乙, createdAt: 时(0) } })).id;
  await prisma.entCustomerClock.create({ data: { customerId: 客户, state: "沉睡", enteredDay: 日(-1) } });
  await setSetting("business", { projectMode: true });
  await setSetting("orgRules", 规则);
  invalidateSettingsCache();
  还原 = 注入开关读取((k) => ((k as string) === 冷项目新口径开关 ? true : undefined));
});
afterEach(() => { 还原?.(); 还原 = null; vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllEnvs(); });

const 收 = async (n: number, 间隔 = 1) => (await 冷项目分档(await 读组织(), await 生效组织规则(), 时(n), 间隔));

describe("沉睡客户名下的项目照发照出（E-989 更正）", () => {
  it("第 21 天：客户钟沉睡，负责人和直属上级照收项目即将停滞", async () => {
    const m = await 收(21);
    expect(m.get(乙)?.负责.length).toBe(1);
    expect(m.get(甲)?.上级.length).toBe(1);
  });
  it("第 43 天：沉睡客户的项目出三选一卡、出列表行、汇总出等你选", async () => {
    expect(await 读三选一卡(项目, 乙, 时(43))).not.toBeNull();
    expect((await 读冷项目列表({ id: 乙, role: "SALES" }, 时(43)))[0]).toMatchObject({ 天: 43, 到三选一: true });
    expect((await 收(43)).get(乙)?.待选?.length).toBe(1);
  });
  it("已进公海 / 已删的客户仍不出", async () => {
    await prisma.customer.update({ where: { id: 客户 }, data: { deletedAt: 时(1) } });
    expect(await 读三选一卡(项目, 乙, 时(43))).toBeNull();
    expect((await 收(21)).get(乙)).toBeUndefined();
  });
  it("客户同一天进公海（43 天）：项目跟着走，不出三选一（沉睡客户也一样）", async () => {
    const 短 = { 沉睡: 21, 待回收: 42, 进公海: 1 };
    await setSetting("orgRules", { ...规则, 三态: { ...规则.三态, 内贸: 短, 外贸: 短 } });
    invalidateSettingsCache();
    expect(await 读三选一卡(项目, 乙, 时(43))).toBeNull();
    expect((await 读冷项目列表({ id: 乙, role: "SALES" }, 时(43)))[0].节点).toContain("同日进公海");
    expect((await 收(43)).get(乙)?.待选 ?? []).toEqual([]);
  });
});

describe("换负责人 / 公海领取重新数（和客户钟同一套）", () => {
  const 痕 = (kind: "transfer" | "pool-claim", n: number) => prisma.projectNodeLog.create({ data: { projectId: 项目, userId: 甲, kind, fromOwnerId: 甲, toOwnerId: 乙, at: 时(n), fromPhase: "线索", fromNode: "", toPhase: "线索", toNode: "" } });
  it("公海领取当天归零：第 40 天领走，第 60 天才 20 天、第 61 天 21 天", async () => {
    await 痕("pool-claim", 40);
    expect((await 读冷项目们([项目], 时(60)))[项目]).toBeUndefined();
    expect((await 读冷项目们([项目], 时(61)))[项目]).toMatchObject({ 天: 21, 动静日: 日(40) });
    expect(await 读三选一卡(项目, 乙, 时(46))).toBeNull();
  });
  it("单个项目转让（客户那边没记录、第 1 次）归零", async () => {
    await 痕("transfer", 30);
    expect((await 读冷项目们([项目], 时(50)))[项目]).toBeUndefined();
    expect((await 读冷项目们([项目], 时(51)))[项目]?.天).toBe(21);
  });
  it("客户那边同日记了不归零的转让（clockReset = false）：项目不归零", async () => {
    await prisma.customerOwnerLog.create({ data: { customerId: 客户, userId: 甲, at: 时(30), kind: "assign", fromOwnerId: 甲, toOwnerId: 乙, clockReset: false } });
    await 痕("transfer", 30);
    expect((await 读冷项目们([项目], 时(50)))[项目]).toMatchObject({ 天: 50, 动静日: 日(0) });
  });
});

describe("按项目自己的动静日认轮次（暂缓 / 改起点不挪）", () => {
  it("轮次标记 = 动静日：旧标记（按没动静天数推的）不再认，动静日对得上才认", async () => {
    const 档 = { 三选一: 43 };
    const 轮 = { coldDay: 日(0), deferCount: 1, deferNext: 73 };
    expect(本轮三选一(档, 轮, 48, 时(48), 日(0))).toEqual({ n: 1, 起: 73 });
    // 今天 − 天 = 暂缓后挪到别的日子，老算法认不出这一轮（次数被清）
    expect(本轮三选一(档, 轮, 43, 时(48), 日(0)).n).toBe(1);
    expect(本轮三选一(档, 轮, 43, 时(48)).n).toBe(0);
    expect(本轮三选一(档, 轮, 48, 时(48), 日(3))).toEqual({ n: 0, 起: 43 });
  });
});

describe("可改项", () => {
  it("1：停机跨过第 42 / 43 天（不到 7 天）补最近一次，每个项目一行", async () => {
    expect(首坎漏补(45, 42, 4)).toBe(true);
    expect(首坎漏补(45, 42, 3)).toBe(false); // 第 42 天扫过了
    expect(首坎漏补(45, 42, 9999)).toBe(false); // 水位很旧 / 刚打开：不连补
    const m = await 收(45, 4);
    expect(m.get(乙)?.待选?.length).toBe(1);
    expect(m.get(甲)?.上级.reduce((a, x) => a + x.数, 0)).toBe(1);
  });
  it("3：到了三选一档，在职负责人只收等你选，不再收普通行（第 49 天）", async () => {
    const m = await 收(49);
    expect(m.get(乙)?.负责.length ?? 0).toBe(0);
    expect(m.get(乙)?.待选 ?? []).toEqual([]);
    const n = await 收(43);
    expect(n.get(乙)?.负责.length ?? 0).toBe(0);
    expect(n.get(乙)?.待选?.length).toBe(1);
  });
  it("4：总管理那行写抄送你、标题写出项目停滞；5：第 42 天前后分两行", async () => {
    const 行 = { 客户名: "客", 负责人: 乙, 数: 1, 天: 42, 序: "p" };
    expect(冷项目行文字(行, "总管", () => "乙", { 停滞起: 42 })).toContain("项目停滞，抄送你");
    expect(冷项目行文字(行, "总管", () => "乙", { 停滞起: 42 })).not.toContain("裁决");
    const { title } = 汇总文字([], () => "乙", 甲, { 收: { 负责: [], 代收: [], 上级: [{ ...行, 天: 21 }], 总管: [行] }, 天数: { 标冷: 21, 抄上级: 21, 推总管理: 42 }, 新口径: true });
    expect(title).toContain("项目即将停滞（抄送你）");
    expect(title).toContain("项目停滞（抄送你）");
    // 5：同一客户两个项目，一个 21 天、一个 42 天，分成两行
    await prisma.project.create({ data: { name: "新线索", customerId: 客户, ownerId: 乙, creatorId: 乙, createdAt: 时(21) } });
    const m = await 收(42);
    const 上 = m.get(甲)?.上级 ?? [];
    expect(上.length).toBe(2);
    expect(上.map((x) => x.天).sort()).toEqual([21, 42]);
  });
  it("8：列表节点写项目即将停滞 / 项目停滞", async () => {
    expect((await 读冷项目列表({ id: 乙, role: "SALES" }, 时(25)))[0].节点).toBe("项目即将停滞");
    expect((await 读冷项目列表({ id: 乙, role: "SALES" }, 时(42)))[0].节点).toBe("项目停滞");
  });
});

// ---- 最后一改（审 13）：客户钟条件、放弃转出不归零、汇总指路 / 停用合成一行 / 抄送合成、列表给停用负责人的上级 ----
describe("最后一改 1：只认客户钟是活跃 / 沉睡 / 待回收，没有钟的客户不出", () => {
  it("没有客户钟：提醒、卡、列表都不出；待回收仍出", async () => {
    await prisma.entCustomerClock.delete({ where: { customerId: 客户 } });
    expect((await 收(21)).get(乙)).toBeUndefined();
    expect(await 读三选一卡(项目, 乙, 时(43))).toBeNull();
    expect(await 读冷项目列表({ id: 乙, role: "SALES" }, 时(43))).toEqual([]);
    await prisma.entCustomerClock.create({ data: { customerId: 客户, state: "待回收", enteredDay: 日(-1) } });
    expect((await 收(21)).get(乙)?.负责.length).toBe(1);
    expect(await 读冷项目列表({ id: 乙, role: "SALES" }, 时(43))).toHaveLength(1);
  });
  it("条件对象：开着认三档，关着只认活跃（一字不变）", () => {
    expect(冷项目认的客户钟).toEqual(["活跃", "沉睡", "待回收"]);
    expect(冷项目客户条件(true).entClock).toEqual({ is: { OR: [{ state: "活跃" }, { state: "沉睡" }, { state: "待回收" }] } });
    expect(冷项目客户条件(false).entClock).toEqual({ is: { state: "活跃" } });
  });
});

describe("最后一改 2：主动放弃转出同超时自动转，不归零", () => {
  const 痕 = (reason: string) => prisma.projectNodeLog.create({ data: { projectId: 项目, userId: 系统.id, kind: "transfer", fromOwnerId: 甲, toOwnerId: 乙, reason, at: 时(30), fromPhase: "线索", fromNode: "", toPhase: "线索", toNode: "" } });
  it("放弃转出（系统写、理由带主动放弃）：第 50 天仍是 50 天", async () => {
    await 痕(`分配方式：X；同事 … ${放弃转理由}转给你，原因：…`);
    expect((await 读冷项目们([项目], 时(50)))[项目]).toMatchObject({ 天: 50, 动静日: 日(0) });
  });
  it("系统写的别的转让（理由里没有超时 / 放弃字样）仍归零", async () => {
    await 痕("定时分配");
    expect((await 读冷项目们([项目], 时(50)))[项目]).toBeUndefined();
  });
});

describe("最后一改 3：汇总指路与合成行", () => {
  const 名 = (id: string) => (id === 乙 ? "乙" : id === 甲 ? "甲" : "他人");
  const 行 = (负责人: string, 数: number, 天: number, 序: string) => ({ 客户名: `客${序}`, 负责人, 数, 天, 序 });
  const 天数 = { 标冷: 21, 抄上级: 21, 推总管理: 42 };
  it("开着：放不下的尾行写到『冷项目』页看；关着原句不动", () => {
    const 多 = Array.from({ length: 35 }, (_, i) => 行(甲, 1, 25, `p${String(i).padStart(2, "0")}`));
    expect(汇总文字([], 名, 乙, { 收: { 负责: 多, 代收: [], 上级: [], 总管: [] }, 天数, 新口径: true }).body).toContain("……另有 5 行冷项目，到「冷项目」页看");
    expect(汇总文字([], 名, 乙, { 收: { 负责: 多, 代收: [], 上级: [], 总管: [] }, 天数, 新口径: false }).body).toContain("……另有 5 行冷项目，到客户详情的项目页签看");
  });
  it("开着：停用负责人的项目按负责人合成一行；自己的先列，抄送按负责人合成一行放后面", () => {
    const 收 = { 负责: [行(甲, 1, 22, "a")], 代收: [行(乙, 2, 30, "b"), 行(乙, 3, 44, "c")], 上级: [行("丙", 1, 25, "d"), 行("丙", 2, 23, "e")], 总管: [行("丙", 1, 45, "f")] };
    const 文 = 汇总文字([], 名, 乙, { 收, 天数, 新口径: true }).body.split("\n");
    expect(文).toHaveLength(3);
    expect(文[0]).toBe("乙已停用，名下 5 个项目没动静，请安排交接"); // 最久 44 天，排在自己的 22 天前
    expect(文[1]).toContain("「客a」");
    expect(文[2]).toBe("负责人 他人 名下有 4 个冷项目（最久 45 天没动静，项目停滞，抄送你）");
    expect(新口径冷行们(收, 名, 42, () => "x")[2]).toBe(文[2]);
    // 同一负责人只有一行的抄送：原句不动（仍写客户名）
    expect(新口径冷行们({ 负责: [], 代收: [], 上级: [行("丙", 1, 25, "d")], 总管: [] }, 名, 42, (x, 档) => `${档}:${x.客户名}`)).toEqual(["上级:客d"]);
  });
  it("负责人已停用、收件人兼条线总管理：第 42 天那行进代收（写已停用），不写抄送你", async () => {
    await prisma.entMember.update({ where: { userId: 甲 }, data: { bizRole: "director" } });
    await prisma.user.update({ where: { id: 乙 }, data: { active: false } });
    invalidateSettingsCache();
    const m = await 收(42);
    expect(m.get(甲)?.总管.length ?? 0).toBe(0);
    expect(m.get(甲)?.代收.length).toBe(1);
  });
});

describe("最后一改 可改：列表给停用负责人的直属上级列出", () => {
  it("乙停用：直属上级的冷项目页列出这个项目（已停用、不能选、不出三选一）", async () => {
    await prisma.user.update({ where: { id: 乙 }, data: { active: false } });
    invalidateSettingsCache();
    const 行们 = await 读冷项目列表({ id: 甲, role: "SALES" }, 时(25));
    expect(行们).toHaveLength(1);
    expect(行们[0]).toMatchObject({ 已停用: true, 能选: false, 到三选一: false, 节点: "负责人已停用，请安排交接" });
  });
});

describe("最后一改 可改：客户页冷标和提醒 / 列表 / 卡同一个判断", () => {
  const 条 = (状态: string) => ({ 状态 });
  it("开着：沉睡 / 待回收的标冷，没有钟的不标，驻场暂缓的不标；活跃照旧", () => {
    expect(客户页要标冷({ 活跃: false, 条: 条("沉睡") }, "沉睡")).toBe(true);
    expect(客户页要标冷({ 活跃: false, 条: 条("待回收") }, "待回收")).toBe(true);
    expect(客户页要标冷({ 活跃: false, 条: null }, undefined)).toBe(false);
    expect(客户页要标冷({ 活跃: false, 条: 条("驻场暂缓") }, "沉睡")).toBe(false);
    expect(客户页要标冷({ 活跃: true, 条: null }, "活跃")).toBe(true);
    expect(客户页要标冷(null, "沉睡")).toBe(false);
  });
  it("关着：只有活跃的标冷（一字不变）", () => {
    还原?.(); 还原 = 注入开关读取((k) => ((k as string) === 冷项目新口径开关 ? false : undefined));
    expect(客户页要标冷({ 活跃: false, 条: 条("沉睡") }, "沉睡")).toBe(false);
    expect(客户页要标冷({ 活跃: true, 条: null }, "活跃")).toBe(true);
  });
});
