/**
 * 金额第一刀·读数接线（1212A-67B）：看板列头、列表合计、数据页、业绩报表、首页 AI（订单金额合计 / 签约金额）、复盘卡、提成卡成交金额
 * 全部接统一取法（结算已确认 → 合同 → 预计）；关着「财务管理」一切照旧。
 * 造数：五种阶段（线索 / 商机 / 商机丢单 / 订单进行中 / 订单交付结清）× 结算（无 / 待确认 / 已确认）× 有无合同 × 两种币种，
 *   结算币种有的与项目币种相反（跨币种）。逐角色（销售、销售管理、总管理、系统管理员、创建人只读）看同一批数。
 * 期望值由本文件独立算（不调被测的取数函数）。不依赖今天的日期；数据全是编造的。
 * 财务（只读管理员）的读数口径与系统管理员同一取数，C 单合入财务名单后在那边加一个角色。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { execFileSync } from "node:child_process";
import path from "node:path";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/app/(app)/projects/ProjectsView", () => ({ default: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 写能力开关 } from "@/lib/capability-store";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 读项目列表 } from "@/lib/project/list";
import { 项目现在 } from "@/app/(app)/overview/project-stats";
import { runQuery } from "@/lib/report-run";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 合计金额, 待核算数, 是无合同单, 订单展示金额含来源 } from "@/lib/project/order-amount";
import { 历史成交无合同来源 } from "@/lib/project/system-created";
import { 看板分列 } from "@/lib/project/board";
import { 字典of } from "@/lib/project/stage-dict";
import { 提示词, 读复盘材料 } from "@/lib/project/review-card";

type 人 = { id: string; name: string; role: string };
const 人们: Record<string, 人> = {};
const 作为 = <T,>(谁: 人, fn: () => Promise<T>) => { 忘掉企业版范围(); return 以谁的身份(谁.id, fn); };

type 造 = { 名: string; 阶段: "线索" | "商机" | "订单"; 节点: string; 结局: string | null; 币: "CNY" | "USD"; 合同: number | null; 结算: null | { s: "待确认" | "已确认"; a: number; c: string | null }; 钱: number };
const 造们: 造[] = [];
const 阶段们 = [
  { 阶段: "线索" as const, 节点: "线索验证", 结局: null },
  { 阶段: "商机" as const, 节点: "痛点挖掘", 结局: null },
  { 阶段: "商机" as const, 节点: "痛点挖掘", 结局: "丢单" },
  { 阶段: "订单" as const, 节点: "合同签订", 结局: null },
  { 阶段: "订单" as const, 节点: "合同签订", 结局: "交付结清" },
];
let 序 = 0;
for (const 段 of 阶段们) for (const 币 of ["CNY", "USD"] as const) for (const 有合同 of [false, true]) for (const 结 of [null, "待确认", "已确认"] as const) {
  序++;
  造们.push({
    名: `读|${段.阶段}|${段.结局 ?? "进行"}|${币}|${有合同 ? "有合同" : "无合同"}|${结 ?? "无结算"}|${序}`, ...段, 币,
    合同: 有合同 ? 1000 + 序 : null,
    结算: 结 ? { s: 结, a: 50000 + 序, c: 序 % 2 ? (币 === "CNY" ? "USD" : "CNY") : null } : null, // 奇数序号跨币种，偶数序号币种空（退回项目币种）
    钱: 10 + 序,
  });
}

/** 独立期望：开着 = 三支（订单阶段才有结算、合同）；关着 = 合同 → 预计 */
function 想(p: 造, 开: boolean): { 数: number; 币: string } {
  if (p.阶段 === "订单" && 开 && p.结算?.s === "已确认") return { 数: p.结算.a, 币: p.结算.c || p.币 };
  if (p.阶段 === "订单" && p.合同 != null) return { 数: p.合同, 币: p.币 };
  return { 数: p.钱, 币: p.币 };
}
const 订单计入 = (p: 造) => p.阶段 === "订单";
function 想合计(开: boolean, 取: (p: 造) => boolean = 订单计入): Record<string, number> {
  const 出: Record<string, number> = {};
  for (const p of 造们) if (取(p)) { const m = 想(p, 开); 出[m.币] = Math.round(((出[m.币] ?? 0) + m.数) * 100) / 100; }
  return 出;
}
const 舍 = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v * 100) / 100]).filter(([, v]) => v !== 0));

const 切开 = async (开: boolean) => { await 写能力开关("finance-mgmt", 开); invalidateSettingsCache(); };
const 跑 = (工具: string, args: Record<string, unknown>, me: 人) =>
  以谁的身份(me.id, () =>
    TOOLS.find((t) => t.name === 工具)!.run(args, { userId: me.id, userName: me.name, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [] } as never),
  );

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  const 建人 = async (名: string, role: string, bizRole: string, managerId?: string) => {
    const id = (await prisma.user.create({ data: { email: `${名}@t`, name: 名, title: "", role, password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole, ...(managerId ? { managerId } : {}) } });
    人们[名] = { id, name: 名, role };
  };
  await 建人("管理员", "ADMIN", "admin");
  await 建人("总管理", "SALES", "director");
  await 建人("经理", "SALES", "sales_mgr");
  await 建人("销售", "SALES", "sales", 人们.经理.id);
  await 建人("市场", "SALES", "marketing_mgr");
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  忘掉企业版范围();
  const 客户 = await prisma.customer.create({ data: { name: "编造客户读", phone: "13900001111", salesOwnerId: 人们.销售.id } });
  for (const p of 造们) {
    const 行 = await prisma.project.create({
      data: {
        name: p.名, customerId: 客户.id, ownerId: 人们.销售.id, creatorId: 人们.市场.id, phase: p.阶段, node: p.节点, result: p.结局, closedAt: p.结局 ? new Date(86400_000 * 3) : null,
        amount: p.钱, currency: p.币, contractAmount: p.合同, contractCurrency: p.合同 != null ? p.币 : null,
        ...(p.结算 ? { settleStatus: p.结算.s, settleAmount: p.结算.a, settleCurrency: p.结算.c } : {}),
      },
    });
    // 订单都有「商机 → 订单」留痕（业绩报表按它落段；固定的过去时刻，不依赖今天）
    if (p.阶段 === "订单") await prisma.projectNodeLog.create({ data: { projectId: 行.id, userId: 人们.销售.id, kind: "node", fromPhase: "商机", fromNode: "合同审批", toPhase: "订单", toNode: p.节点, at: new Date(86400_000 * 2) } });
  }
  忘掉企业版范围();
});
afterAll(async () => { await 写能力开关("finance-mgmt", undefined); vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

const 列表 = (谁: 人) => 作为(谁, () => 读项目列表(谁, { pageSize: "100" }));
function 订单组合计(d: Awaited<ReturnType<typeof 列表>>): Record<string, number> {
  const 出: Record<string, number> = {};
  for (const g of d.看板合计) if (g.phase === "订单" && g.result !== "异常状态") 出[g.currency] = Math.round(((出[g.currency] ?? 0) + g.amount) * 100) / 100;
  return 舍(出);
}

describe("一致性：同一批造数，看板列头 = 列表合计 = 数据页 = 业绩报表 = 首页 AI（开着，逐角色）", () => {
  beforeAll(async () => { await 切开(true); });
  afterAll(async () => { await 切开(false); });

  for (const 角色 of ["销售", "经理", "总管理", "管理员"]) {
    it(`${角色}：看板列头合计 = 列表行相加 = 独立期望`, async () => {
      const d = await 列表(人们[角色]);
      expect(d.总数).toBe(造们.length);
      const 期望 = 舍(想合计(true));
      expect(订单组合计(d)).toEqual(期望);
      // 列表合计：行里带结算三列，逐行用统一取法相加
      const 加: Record<string, number> = {};
      for (const r of d.行) if (r.phase === "订单") { const m = 合计金额(r as never, true); 加[m.币种] = Math.round(((加[m.币种] ?? 0) + m.数) * 100) / 100; }
      expect(舍(加)).toEqual(期望);
    });
    it(`${角色}：首页 AI 订单金额合计（list_projects）= 同一批期望`, async () => {
      const r = await 跑("list_projects", { result: "全部", phase: "订单" }, 人们[角色]);
      expect(舍((r.data as { 订单金额合计: Record<string, number> }).订单金额合计)).toEqual(舍(想合计(true)));
    });
  }

  it("数据页（项目现在）订单阶段进行中金额 = 期望（只算本位币 CNY，外币单只计个数）", async () => {
    for (const 角色 of ["销售", "经理", "总管理", "管理员"]) {
      const d = await 作为(人们[角色], () => 项目现在("CNY"));
      const 订单 = d.阶段.find((x) => x.phase === "订单")!;
      const 期 = 想合计(true, (p) => p.阶段 === "订单" && p.结局 == null);
      expect(订单.amount, 角色).toBe(期.CNY ?? 0);
    }
  });

  it("业绩报表 / 首页 AI 签约金额（runQuery contract_amount）：按币种合计 = 订单（非异常）的期望；期间口径不变（单数 = 订单数）", async () => {
    const 行 = await runQuery({ metric: "contract_amount", groupBy: null, from: null, to: null } as never, { ...DEFAULT_BUSINESS, projectMode: true });
    const 加: Record<string, number> = {};
    for (const r of 行) 加[r.currency ?? "?"] = Math.round(((加[r.currency ?? "?"] ?? 0) + r.value) * 100) / 100;
    expect(舍(加)).toEqual(舍(想合计(true)));
    const 单 = await runQuery({ metric: "contract_count", groupBy: null, from: null, to: null } as never, { ...DEFAULT_BUSINESS, projectMode: true });
    expect(单.reduce((n, r) => n + r.value, 0)).toBe(造们.filter(订单计入).length);
  });

  it("创建人只读（市场建的、负责人在圈外）：列头 / 列表 / AI / 签约金额都不含钱，行里结算三列置空", async () => {
    const d = await 列表(人们.市场);
    const 订单行 = d.行.filter((r) => r.phase === "订单");
    // 只因创建人看得到的行：金额 0、合同金额与结算三列都不给
    for (const r of 订单行) {
      expect(r.创建人只读, r.name).toBe(true);
      expect(r.amount).toBe(0);
      expect(r.contractAmount ?? null).toBeNull();
      expect((r as unknown as { settleAmount: unknown }).settleAmount ?? null).toBeNull();
      expect((r as unknown as { settleStatus: unknown }).settleStatus ?? null).toBeNull();
    }
    expect(订单组合计(d)).toEqual({});
    const ai = await 跑("list_projects", { result: "全部", phase: "订单" }, 人们.市场);
    expect(舍((ai.data as { 订单金额合计?: Record<string, number> }).订单金额合计 ?? {})).toEqual({});
    for (const x of (ai.data as { 项目: Record<string, unknown>[] }).项目.filter((y) => y.阶段 === "订单")) { expect(x.订单金额).toBe(0); expect(x.金额来源).toBeUndefined(); }
    const q = await 跑("query_metric", { metric: "contract_amount", groupBy: null, from: null, to: null }, 人们.市场);
    // 造数的结算 / 合同金额都带序号尾号（50000+序、1000+序），合计是它们的和：不能拿单个整数去找。
    // 做法：取回 value 全部数字，创建人的一个钱数都不许有（全 0 或空）；同一查询管理员的有钱，证明这个断言抓得到
    const 数们 = (o: unknown) => [...JSON.stringify(o).matchAll(/"value":(-?[\d.]+)/g)].map((m) => Number(m[1]));
    expect(数们(q.data).filter((v) => v !== 0)).toEqual([]);
    const 管 = await 跑("query_metric", { metric: "contract_amount", groupBy: null, from: null, to: null }, 人们.管理员);
    expect(数们(管.data).filter((v) => v > 0).length).toBeGreaterThan(0);
  });

  it("首页 AI 项目行：字段叫「订单金额」带来源（结算 / 合同 / 预计）；已确认的取结算", async () => {
    const r = await 跑("list_projects", { result: "全部", phase: "订单" }, 人们.管理员);
    const 项 = (r.data as { 项目: Record<string, unknown>[] }).项目;
    expect(项.length).toBeGreaterThan(5);
    const 来源们 = new Set(项.map((x) => x.金额来源));
    expect(来源们).toEqual(new Set(["结算", "合同", "预计"]));
    for (const x of 项) expect(x["订单金额（合同优先）"]).toBeUndefined();
  });
});

describe("开关关着：界面、数字逐字不变（对拍老写法）", () => {
  beforeAll(async () => { await 切开(false); });
  for (const 角色 of ["销售", "管理员"]) {
    it(`${角色}：列头合计 = 老取法（合同优先、无结算）；行里没有结算三列；AI 字段名仍是「订单金额（合同优先）」；业绩报表仍取预计成交金额`, async () => {
      const d = await 列表(人们[角色]);
      expect(订单组合计(d)).toEqual(舍(想合计(false)));
      for (const r of d.行) for (const k of ["settleAmount", "settleCurrency", "settleStatus"]) expect(k in r, `${r.name} ${k}`).toBe(false);
      const ai = await 跑("list_projects", { result: "全部", phase: "订单" }, 人们[角色]);
      const 项 = (ai.data as { 项目: Record<string, unknown>[] }).项目;
      expect(项.every((x) => "订单金额（合同优先）" in x && !("订单金额" in x) && !("金额来源" in x))).toBe(true);
      expect(舍((ai.data as { 订单金额合计: Record<string, number> }).订单金额合计)).toEqual(舍(想合计(false)));
    });
  }
  it("业绩报表关着：取项目预计成交金额（订单留痕那批），和改前一字不差", async () => {
    const 行 = await runQuery({ metric: "contract_amount", groupBy: null, from: null, to: null } as never, { ...DEFAULT_BUSINESS, projectMode: true });
    const 加: Record<string, number> = {};
    for (const r of 行) 加[r.currency ?? "?"] = Math.round(((加[r.currency ?? "?"] ?? 0) + r.value) * 100) / 100;
    const 老: Record<string, number> = {};
    for (const p of 造们) if (订单计入(p)) 老[p.币] = Math.round(((老[p.币] ?? 0) + p.钱) * 100) / 100;
    expect(舍(加)).toEqual(舍(老));
  });
});

describe("无合同单数、待核角标：已确认结算的单不再算（开着）；关着不变", () => {
  let 无合同id: string, 待核id: string;
  beforeAll(async () => {
    const 客户 = await prisma.customer.create({ data: { name: "编造客户无合同", phone: "13900002222", salesOwnerId: 人们.销售.id } });
    const 建 = (名: string, 额外: object) => prisma.project.create({ data: { name: 名, customerId: 客户.id, ownerId: 人们.销售.id, creatorId: 人们.销售.id, phase: "订单", node: "合同签订", amount: 7, currency: "CNY", source: 历史成交无合同来源, ...额外 } as never });
    await 建("无合同未确认", {});
    无合同id = (await 建("无合同已确认", { settleStatus: "已确认", settleAmount: 9, settleCurrency: "CNY" })).id;
    待核id = (await 建("待核已确认", { amountPending: true, contractAmount: 5, contractCurrency: "CNY", settleStatus: "已确认", settleAmount: 6, settleCurrency: "CNY", source: null })).id;
    await 建("待核未确认", { amountPending: true, contractAmount: 5, contractCurrency: "CNY", source: null });
  });
  const 订单列 = async (谁: 人) => {
    const d = await 列表(谁);
    return { d, 列: 看板分列(d.行, 字典of(true), undefined, d.看板合计).find((c) => c.列 === "合同签订")! };
  };
  it("开着：无合同单数只剩未确认的 1 个；已确认的金额进合计；待核数只剩未确认的", async () => {
    await 切开(true);
    const { d, 列 } = await 订单列(人们.管理员);
    expect(列.无合同单数).toBe(1);
    const 行 = d.行.find((r) => r.id === 无合同id)!;
    expect((行 as unknown as { 历史成交无合同?: boolean }).历史成交无合同).toBeUndefined();
    const 待 = d.行.find((r) => r.id === 待核id)!;
    expect(待.amountPending).toBeUndefined();
    expect(d.行.find((r) => r.name === "待核未确认")!.amountPending).toBe(true);
    expect(列.待核数).toBe(1);
    expect(待核算数({ phase: "订单", amount: 1, currency: "CNY", amountPending: true, settleStatus: "已确认", settleAmount: 2 }, true)).toBe(false);
    expect(待核算数({ phase: "订单", amount: 1, currency: "CNY", amountPending: true, settleStatus: "待确认", settleAmount: 2 }, true)).toBe(true);
    expect(待核算数({ phase: "订单", amount: 1, currency: "CNY", amountPending: true, settleStatus: "已确认", settleAmount: 2 }, false)).toBe(true);
    expect(是无合同单({ phase: "订单", amount: 1, currency: "CNY", source: 历史成交无合同来源, contractAmount: null, settleStatus: "已确认", settleAmount: 2 }, true)).toBe(false);
    expect(订单展示金额含来源({ phase: "订单", amount: 1, currency: "CNY", settleStatus: "已确认", settleAmount: 2 }, true).来源).toBe("结算");
    await 切开(false);
  });
  it("关着：无合同单数 = 2（两个都算），待核数 = 2，和改前一样", async () => {
    await 切开(false);
    const { d, 列 } = await 订单列(人们.管理员);
    expect(列.无合同单数).toBe(2);
    expect(d.行.find((r) => r.id === 待核id)!.amountPending).toBe(true);
    expect(列.待核数).toBe(2);
  });
});

describe("复盘卡 / 提成卡成交金额", () => {
  it("复盘材料：开着 = 展示金额并标来源；关着仍是预计成交金额、不带来源", async () => {
    const 底 = { name: "编造", phase: "订单", node: "合同签订", result: null, amount: 10, currency: "CNY", contractAmount: 20, contractCurrency: "CNY", settleStatus: "已确认", settleAmount: 30, settleCurrency: "CNY", nextStepText: null, createdAt: new Date(0) };
    await 切开(true);
    const 开 = await 读复盘材料("不存在的项目id", [], 底);
    expect(开.项目.金额).toBe(30);
    expect(开.项目.金额来源).toBe("结算");
    expect(开.项目.金额币种).toBe("CNY");
    expect(提示词(开)).toContain("金额 30 CNY（结算）");
    await 切开(false);
    const 关 = await 读复盘材料("不存在的项目id", [], 底);
    expect(关.项目.金额).toBe(10);
    expect(关.项目.金额来源).toBeUndefined();
    expect(提示词(关)).toContain("金额 10");
    expect(提示词(关)).not.toContain("（结算）");
  });
});

describe("只读差额脚本 scripts/ent-settle-diff.cjs（在测试库跑通；只出合计与条数，不出人名客户名）", () => {
  it("分线 / 分月 / 分状态 / 取自哪一支；改前 = 预计成交金额，改后 = 统一取法", async () => {
    await 切开(true);
    const 库 = path.resolve(__dirname, "../prisma/test.db");
    const 出 = execFileSync("node", ["--no-warnings", path.resolve(__dirname, "../scripts/ent-settle-diff.cjs"), 库], { encoding: "utf8" });
    expect(出).toContain("分线");
    expect(出).toContain("分月");
    expect(出).toContain("分状态");
    expect(出).toContain("取自哪一支");
    for (const 名 of ["编造客户", "读|订单"]) expect(出, 名).not.toContain(名);
    // 改前合计（CNY）= 订单留痕那批的预计成交金额；改后 = 期望
    const 前 = 造们.filter(订单计入).filter((p) => p.币 === "CNY").reduce((n, p) => n + p.钱, 0);
    expect(出).toContain(`| ${前} |`);
    expect(出).toMatch(/- 结算：\d+/);
    expect(出).toMatch(/- 合同：\d+/);
    expect(出).toMatch(/- 预计：\d+/);
    expect(() => execFileSync("node", ["--no-warnings", path.resolve(__dirname, "../scripts/ent-settle-diff.cjs"), 库, "--起", "bad"], { encoding: "utf8", stdio: "pipe" })).toThrow();
    // 区间：止在最早进订单那天之前 = 0 个项目
    const 空 = execFileSync("node", ["--no-warnings", path.resolve(__dirname, "../scripts/ent-settle-diff.cjs"), 库, "--止", "1970-01-01"], { encoding: "utf8" });
    expect(空).toContain("0 个项目");
    await 切开(false);
  });
});

describe("差额脚本：现在已不在订单阶段的只剩预计金额；带 --起 时取区间内第一次进订单（和报表一致）", () => {
  const 脚本 = () => path.resolve(__dirname, "../scripts/ent-settle-diff.cjs");
  const 库 = () => path.resolve(__dirname, "../prisma/test.db");
  const 日 = 86400_000;
  it("退回商机的单：结算 / 合同金额不认，改后 = 预计成交金额", async () => {
    await 切开(true);
    const 客 = await prisma.customer.findFirstOrThrow({ select: { id: true } });
    const x = await prisma.project.create({ data: { name: "差额退回单", customerId: 客.id, ownerId: 人们.销售.id, creatorId: 人们.销售.id, phase: "商机", node: "痛点挖掘", amount: 999003, currency: "CNY", contractAmount: 999001, contractCurrency: "CNY", settleStatus: "已确认", settleAmount: 999002, settleCurrency: "USD" } });
    try {
      await prisma.projectNodeLog.create({ data: { projectId: x.id, userId: 人们.销售.id, kind: "node", fromPhase: "商机", fromNode: "合同审批", toPhase: "订单", toNode: "合同签订", at: new Date(日 * 5) } });
      const 出 = execFileSync("node", ["--no-warnings", 脚本(), 库()], { encoding: "utf8" });
      expect(出).toContain("| 商机 | CNY | 1 | 999003 | 999003 | 0 | 0 |");
      expect(出).not.toContain("999001");
      expect(出).not.toContain("999002");
    } finally {
      await prisma.projectNodeLog.deleteMany({ where: { projectId: x.id } });
      await prisma.project.delete({ where: { id: x.id } });
    }
    await 切开(false);
  });
  it("--起：早先进过订单、区间内又进一次的项目，按区间内那次算（报表同口径）；区间里只有更早那次的不算", async () => {
    await 切开(true);
    const 客 = await prisma.customer.findFirstOrThrow({ select: { id: true } });
    const y = await prisma.project.create({ data: { name: "差额二次进订单", customerId: 客.id, ownerId: 人们.销售.id, creatorId: 人们.销售.id, phase: "订单", node: "合同签订", amount: 888001, currency: "CNY", contractAmount: 888002, contractCurrency: "CNY" } });
    try {
      for (const d of [10, 200]) await prisma.projectNodeLog.create({ data: { projectId: y.id, userId: 人们.销售.id, kind: "node", fromPhase: "商机", fromNode: "合同审批", toPhase: "订单", toNode: "合同签订", at: new Date(日 * d) } });
      const 起 = execFileSync("node", ["--no-warnings", 脚本(), 库(), "--起", "1970-04-01"], { encoding: "utf8" });
      expect(起).toContain("| 1970-07 | CNY | 1 | 888001 | 888002 |");
      const 止 = execFileSync("node", ["--no-warnings", 脚本(), 库(), "--止", "1970-01-20"], { encoding: "utf8" });
      expect(止).toContain("| 1970-01 | CNY | 1 | 888001 | 888002 |"); // 区间只含第一次（第 10 天）→ 按第一次落 1 月
      // 和报表同一问：区间 [起, ∞) 里这个项目的金额按 888002 计（runQuery 的取数用同一规则：区间进日志的 where、每项目取第一次）
      const 报表 = await runQuery({ metric: "contract_amount", groupBy: "month", from: new Date(日 * 100), to: null } as never, { ...DEFAULT_BUSINESS, projectMode: true });
      expect(报表.some((r) => r.value >= 888002)).toBe(true);
    } finally {
      await prisma.projectNodeLog.deleteMany({ where: { projectId: y.id } });
      await prisma.project.delete({ where: { id: y.id } });
    }
    await 切开(false);
  });
});
