/**
 * T-0696 第 3 轮：隐藏结算底价开着，操作日志里的底价读取时遮（旧日志一样遮）；结算金额比例对销售管理、组员也藏；AI 问底价直说已隐藏。
 * 三个开关全关：日志、提成卡、AI 字段和改前一样。数据都是编的，不依赖日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

// 数 SQL 要在第一次建客户端之前打开 query 事件（主连接、只读通道都数）
const 临时 = vi.hoisted(() => ({ 开: false, 句: [] as string[], 们: [] as { $queryRawUnsafe: (sql: string) => Promise<unknown> }[] }));
vi.mock("@/generated/prisma", async (orig) => {
  const m = await orig<typeof import("@/generated/prisma")>();
  return { ...m, PrismaClient: class extends m.PrismaClient { constructor(o?: ConstructorParameters<typeof m.PrismaClient>[0]) { super({ ...(o ?? {}), log: [{ emit: "event", level: "query" }] } as never); 临时.们.push(this as never); (this as unknown as { $on: (e: string, f: (x: { query: string }) => void) => void }).$on("query", (e) => { if (临时.开 && e.query !== "SELECT 1") 临时.句.push(e.query); }); } } };
});

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { 都等齐 } from "./query-log";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 可标已开票键 } from "@/lib/enterprise/org-core";
import { 开票列表财务, 能进设置 } from "@/lib/enterprise/permissions";
import { 权限组织 } from "@/lib/enterprise/org";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 默认组织规则 } from "@/lib/project/org-rules";
import { 日志范围of } from "@/lib/enterprise/log-scope";
import { 读操作日志页 } from "@/lib/enterprise/log-read";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 发起合并申请, 处理合并申请 } from "@/lib/enterprise/merge-request";
import { 按客户编号读操作日志 } from "@/app/(app)/settings/audit-customer-actions";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 存项目底价, 改提成比例 } from "@/packs/finance/ui/projects/commission-actions";
import { 固定行说明 } from "@/packs/finance/lib/commission";
import { 认字段, 查询表 } from "@/lib/agent/query";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 负责人: 人, 销管: 人, 组员: 人, 同事: 人, 财务: 人, 管: 人;
let 项目id = "", 客户id = "";
const 底价 = 73123;
let 序 = 0; // 日志按先后给不同时刻，排序才定得下来

const 造人 = async (key: string, name: string, bizRole: string, 补: object = {}): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...补 } });
  return { id: u.id, name, email: `${key}@x`, role: "SALES", title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 看日志 = (u: 人) => 以(u, async () => {
  const org = await 权限组织();
  return (await 读操作日志页(日志范围of(u, org, 能进设置(u, org)), u)).行们;
});
const 记 = (补: { action?: string; entity: string; entityId: string | null; summary: string; detail?: unknown; userId?: string }) =>
  prisma.auditLog.create({ data: { at: new Date(++序 * 1000), userId: 负责人.id, userName: "测试负责人", action: "update", ...补, detail: 补.detail === undefined ? null : typeof 补.detail === "string" ? 补.detail : JSON.stringify(补.detail) } });
const 隐 = async (开: boolean) => { for (const k of ["finance-mgmt", "settle-pick", "settle-base-off"]) await 写能力开关(k, 开 ? true : undefined); };
const 设口径 = async (id: string, 结算金额: boolean) => {
  await setSetting("entCommissionRatesByUser", 结算金额 ? { [id]: { 口径: "结算金额", 结算金额比例: 6.37 } } : {});
  invalidateSettingsCache();
};
const 卡 = async (u: 人) => {
  const r = await 以(u, () => 读项目详情(mocks.user as never, 项目id));
  if (r.种 !== "有") throw new Error(`${u.name} 读不到`);
  return r.props.p.提成!;
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  销管 = await 造人("sm", "测试销管", "sales_mgr");
  负责人 = await 造人("own", "测试负责人", "sales", { managerId: 销管.id });
  组员 = await 造人("ms", "测试组员", "sales", { managerId: 销管.id });
  同事 = await 造人("os", "测试同事", "sales");
  财务 = await 造人("fin", "测试财务", "admin");
  管 = await 造人("dir", "测试总管理", "director");
  开票列表财务.add(财务.id);
  await setSetting(可标已开票键, [财务.id]);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting("orgRules", 默认组织规则);
  await 隐(true);
  客户id = (await prisma.customer.create({ data: { name: "编造客户", phone: "", customerNo: 7, salesOwnerId: 负责人.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造订单 88", customerId: 客户id, ownerId: 负责人.id, creatorId: 负责人.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY", contractAmount: 120077, contractCurrency: "CNY" } })).id;
  await prisma.projectMember.create({ data: { projectId: 项目id, userId: 组员.id, inviteStatus: "JOINED" } });
  await 设口径(负责人.id, false);
  忘掉企业版范围();
});
afterEach(async () => { await 等通知推完(); vi.restoreAllMocks(); vi.unstubAllEnvs(); 开票列表财务.delete(财务.id); invalidateSettingsCache(); 清能力缓存(); 忘掉企业版范围(); });

/** 每一种会写底价数字的日志各一条（写法照各写入处）；人都是销管的下属 */
const 造各种 = async () => {
  const 另单 = (await prisma.project.create({ data: { name: "另一单", customerId: 客户id, ownerId: 负责人.id, creatorId: 负责人.id, phase: "订单", node: "生产备货" } })).id;
  await 记({ entity: "EntCommission", entityId: 项目id, summary: `项目「编造订单 88」的结算底价：70001.5 → ${底价}（已在订单阶段，实际提成按现在的比例固定）`, detail: { 项目底价: { 前: 70001.5, 后: 底价 }, 固定了: true, 算式: "70000+3123" } });
  await 记({ action: "settle-base", entity: "Project", entityId: 项目id, summary: "项目「编造订单 88」补结算底价", detail: { 改前: { 底价: null, 币种: null }, 改后: { 底价, 币种: "CNY" }, 负责人: 负责人.id } });
  await 记({ action: "settle-fill", entity: "Project", entityId: 项目id, summary: "项目「编造订单 88」填结算：结算金额 — → 9,000 USD（待确认）", detail: { 改前: { 结算金额: null, 底价: null }, 改后: { 结算金额: 9000, 币种: "USD", 底价 }, 算式: { 结算金额: "4500*2", 底价: "70000+3123" } } });
  await 记({ action: "merge-request-done", entity: "Customer", entityId: 客户id, summary: `合并申请通过：测试负责人 发起。合并前：「编造客户」：「编造订单 88」订单·进行中，回款 1 笔 CNY 640，提成 底价 ${底价}，未固定；「另一单」订单·进行中，回款 无，提成 已固定 5500`,
    // 真的日志都带合并前快照，按里面的项目判看不看得到提成（T-0830）
    detail: { 合并前: { 客户: { [客户id]: { 名: "编造客户", 负责人: 负责人.id, 无效: false, 状态: null } }, 项目: Object.fromEntries([[项目id, "编造订单 88", `底价 ${底价}，未固定`, `${底价}::`], [另单, "另一单", "已固定 5500", "::5500"]].map(([id, 名, 提成, 提成键]) => [id, { 客户: 客户id, 名, 负责人: 负责人.id, 阶段: "订单", 节点: "生产备货", 结局: null, 回款: "无", 回款键: "", 提成, 提成键, 无效: false }])) } } });
  await 记({ entity: "Setting", entityId: "entCommissionRates", summary: "提成比例：内贸 底价 2.37% → 3.41%，溢价 31.9% → 32.8%", detail: { 前: { 内贸: { 底价比例: 2.37, 溢价比例: 31.9 } }, 后: { 内贸: { 底价比例: 3.41, 溢价比例: 32.8 } } } });
  await 记({ action: "commission-autofix", entity: "Project", entityId: 项目id, summary: "配好结算金额比例，项目「编造订单 88」待配比例的提成已按它固定：5500 CNY", detail: { 结算金额比例: 6.37, 合计: 5500 } });
  await 记({ entity: "EntCommission", entityId: 项目id, summary: "旧日志，明细坏了", detail: `{"项目底价":{"后":${底价}` });
  await 记({ entity: "EntCommission", entityId: "已经彻底删了", summary: `项目「没了」的结算底价：空 → ${底价}`, detail: { 项目底价: { 前: null, 后: 底价 } } });
};
const 露 = (行们: { summary: string; detail: string | null }[]) => {
  // 快照里带着毫秒时间，恰好落在 32.8 秒会被当成比例露出来：先去掉时间再找
  const 字 = 行们.map((r) => `${r.summary}|${r.detail ?? ""}`).join("\n").replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "");
  return ["73123", "70001.5", "70000", "3123", "2.37", "3.41", "31.9", "32.8", "6.37"].filter((n) => 字.includes(n));
};

describe("一、操作日志读取时遮底价", () => {
  it("真的存一次底价：销售管理在操作日志看到「已隐藏」，项目名和空照给；系统管理员照看数字；库里不改", async () => {
    expect(await 以(负责人, () => 存项目底价(项目id, 底价, { 结算币种: null, 底价: null, 底价币种: null }, null, "CNY"))).toMatchObject({ ok: true, 变了: true });
    const 销 = (await 看日志(销管)).filter((r) => r.entity === "EntCommission");
    expect(销).toHaveLength(1);
    expect(销[0].summary).toContain("项目「编造订单 88」的结算底价：空 → 已隐藏");
    expect(JSON.parse(销[0].detail!).项目底价).toEqual({ 前: null, 后: "已隐藏" });
    expect(露((await 看日志(管)).filter((r) => r.entity === "EntCommission"))).toContain("73123");
    expect((await prisma.auditLog.findFirstOrThrow({ where: { entity: "EntCommission" } })).summary).toContain(String(底价));
  });

  it("每一种带底价的旧日志都遮，条数、结算金额、回款、提成合计、币种照给", async () => {
    await 造各种();
    const 销 = await 看日志(销管), 全 = await 看日志(管);
    expect(露(全), "对照：这个查法对系统管理员那份查得出").toHaveLength(9);
    expect(露(销)).toEqual([]);
    expect(销.map((r) => r.id)).toEqual(全.map((r) => r.id));
    const 字 = 销.map((r) => `${r.summary}|${r.detail ?? ""}`).join("\n");
    for (const 留 of ["编造订单 88", "9,000 USD", '"结算金额":9000', "4500*2", "CNY 640", "已固定 5500", "5500 CNY", '"合计":5500', "提成 底价 已隐藏，未固定", "底价 已隐藏 → 已隐藏，溢价 已隐藏 → 已隐藏"]) expect(字).toContain(留);
  });

  it("按日志对应的项目判本人：按底价提成的销售管理看自己项目的照给，别人项目、设置、删没了的从严；改按结算金额后自己的也遮", async () => {
    await 造各种();
    await prisma.project.update({ where: { id: 项目id }, data: { ownerId: 销管.id } });
    const 自己的 = (await 看日志(销管)).filter((r) => r.entityId === 项目id), 别的 = (await 看日志(销管)).filter((r) => r.entityId !== 项目id);
    expect(露(自己的)).toEqual(["73123", "70001.5", "70000", "3123", "6.37"]);
    expect(露(别的)).toEqual([]);
    await prisma.project.update({ where: { id: 项目id }, data: { deletedAt: new Date(0) } });
    expect(露((await 看日志(销管)).filter((r) => r.entityId === 项目id)), "进了回收站的自己项目照判本人").toContain("73123");
    await 设口径(销管.id, true);
    expect(露((await 看日志(销管)).filter((r) => r.entityId === 项目id)), "自己的结算金额比例照给").toEqual(["6.37"]);
  });

  it("按客户编号查也遮", async () => {
    await 造各种();
    const r = await 以(销管, () => 按客户编号读操作日志("7"));
    if (!r.ok) throw new Error(r.error);
    expect(r.行们.map((x) => x.summary).join()).toContain("底价 已隐藏，未固定");
    expect(露(r.行们)).toEqual([]);
  });

  it("开关打开前提交、打开后才通过的合并申请：旧快照的底价进了日志，读取时遮住", async () => {
    await 隐(false);
    const 另 = (await prisma.customer.create({ data: { name: "编造客户二", phone: "", salesOwnerId: 同事.id } })).id;
    const 另单 = (await prisma.project.create({ data: { name: "另一单", customerId: 另, ownerId: 同事.id, creatorId: 同事.id, phase: "订单", node: "生产备货" } })).id;
    await prisma.entCommission.create({ data: { projectId: 另单, basePrice: 底价 } });
    const 发 = await 以(负责人, () => 发起合并申请(prisma, 客户id, 另, 负责人, { 已核对: true }));
    if (!发.ok) throw new Error(发.error);
    await 隐(true);
    expect(await 以(同事, () => 处理合并申请(prisma, 发.requestId, 同事, "同意", { 已问过: true }))).toMatchObject({ ok: true, 状态: "已合并" });
    const 库里 = await prisma.auditLog.findMany({ where: { action: "merge-request-done" } });
    expect(露(库里), "库里确实带着").toContain("73123");
    const 销 = (await 看日志(销管)).filter((r) => r.action === "merge-request-done");
    expect(销).toHaveLength(库里.length);
    expect(露(销)).toEqual([]);
    expect(露(await 看日志(销管))).toEqual([]);
  });

  it("不逐行查库：带底价的日志多几十条、跨多个项目，查项目和口径的次数不变", async () => {
    await 造各种();
    const 数 = async () => {
      忘掉企业版范围();
      临时.句 = []; 临时.开 = true;
      await 都等齐(临时.们, 临时.句); 临时.句 = [];
      try { await 看日志(销管); await 都等齐(临时.们, 临时.句); } finally { 临时.开 = false; }
      return 临时.句.length;
    };
    await 数();
    const 少 = await 数();
    expect(少).toBeGreaterThan(0);
    for (let i = 0; i < 40; i++) {
      const p = await prisma.project.create({ data: { name: `编造${i}`, customerId: 客户id, ownerId: i % 2 ? 负责人.id : 组员.id, creatorId: 负责人.id } });
      await 记({ entity: "EntCommission", entityId: p.id, summary: `项目「编造」的结算底价：空 → ${底价}` });
    }
    expect(await 数()).toBe(少);
    expect(露(await 看日志(销管))).toEqual([]);
  });

  it("三个开关全关：销售管理看到的和库里一字不差", async () => {
    await 造各种();
    await 隐(false);
    const 库 = await prisma.auditLog.findMany({ where: { userId: 负责人.id }, orderBy: { id: "asc" } });
    expect([...(await 看日志(销管))].filter((r) => r.userId === 负责人.id).sort((a, b) => (a.id < b.id ? -1 : 1))).toEqual(库);
  });

  it("系统管理员改提成比例：销售管理兼看得到时也遮（设置类没有项目，从严）", async () => {
    await prisma.entMember.update({ where: { userId: 管.id }, data: { managerId: 销管.id } });
    忘掉企业版范围();
    expect(await 以(管, () => 改提成比例({ 内贸: { 底价比例: 3.41 } } as never))).toMatchObject({ ok: true, 变了: true });
    const 库 = await prisma.auditLog.findFirstOrThrow({ where: { entityId: "entCommissionRates" } });
    expect(露([库])).toEqual(["3.41"]);
    expect(露(await 看日志(销管))).toEqual([]);
  });
});

describe("二、按结算金额提成：比例对销售管理、组员也藏", () => {
  it("未固定、已固定：销售管理和组员只有合计，不说「待配比例」；负责人本人、财务、系统管理员照看比例", async () => {
    await 设口径(负责人.id, true);
    for (const 固定 of [false, true]) {
      if (固定) await prisma.entCommission.create({ data: { projectId: 项目id, fixedAt: new Date(0), fixedDeal: 120077, fixedRateAmount: 6.37, fixedMode: "结算金额", fixedTotal: 7648.9, fixedCurrency: "CNY" } });
      for (const u of [销管, 组员]) {
        const t = await 卡(u);
        expect(JSON.stringify(t), u.name).not.toContain("6.37");
        expect(t, u.name).toMatchObject({ 口径: "结算金额", 结算金额比例: null, 比例隐: true, 结算金额预估: { 合计: 7648.9, 结算金额比例: null } });
        if (固定) { expect(t.结算金额实际).toMatchObject({ 合计: 7648.9, 结算金额比例: null }); expect(固定行说明(t)).toBe("赢单时按结算金额固定，已固定的不变；这里只给合计"); }
      }
      for (const u of [负责人, 财务, 管]) {
        const t = await 卡(u);
        expect(t, u.name).toMatchObject({ 结算金额比例: 6.37, 结算金额预估: { 结算金额比例: 6.37 } });
        expect(t, u.name).not.toHaveProperty("比例隐");
        if (固定) expect(固定行说明(t), u.name).toBe("赢单时按结算金额 × 6.37% 固定");
      }
    }
    await 写能力开关("settle-base-off", undefined);
    for (const u of [销管, 组员]) {
      const t = await 卡(u);
      expect(t, `隐底价关：${u.name}`).toMatchObject({ 结算金额比例: 6.37, 结算金额实际: { 结算金额比例: 6.37 } });
      expect(t).not.toHaveProperty("比例隐");
    }
  });

  it("还没配比例：照旧说待配，不标藏", async () => {
    await setSetting("entCommissionRatesByUser", { [负责人.id]: { 口径: "结算金额" } });
    invalidateSettingsCache();
    expect(await 卡(销管)).not.toHaveProperty("比例隐");
  });
});

describe("三、AI 问底价", () => {
  it("隐底价开着：底价、溢价、比例都直说已隐藏，不落到定格口径；别的字段照认；开关关着和原来一样", async () => {
    for (const s of ["底价", "结算底价", "定格底价", "项目溢价", "溢价提成比例", "basePrice"]) expect(() => 认字段("提成", s), s).toThrow("底价已隐藏，请在项目页查看");
    expect(() => 认字段("项目", "底价")).toThrow("底价已隐藏，请在项目页查看");
    expect(认字段("提成", "定格口径").列).toBe("fixedMode");
    expect(认字段("提成", "提成总额").列).toBe("fixedTotal");
    await 隐(false);
    expect(认字段("提成", "底价").列).toBe("basePrice");
    expect(认字段("提成", "定格底价").列).toBe("fixedBase");
    expect(Object.keys(查询表("提成").字段)).toContain("底价");
    expect(() => 认字段("项目", "底价")).toThrow("没有「底价」这个字段");
  });
});

describe("四、全角数字也遮", () => {
  it("按算式填底价：算式原文带全角数字，销售管理看到的明细里一个数字都不剩；系统管理员照看", async () => {
    await 隐(true);
    await 记({ entity: "EntCommission", entityId: 项目id, summary: "全角那条的结算底价：空 → ７５０００", detail: { 项目底价: { 前: null, 后: 75000 }, 算式: "=７５,０００．５×１" } });
    const 那条 = async (u: 人) => (await 看日志(u)).find((r) => r.summary.startsWith("全角那条"))!;
    const r = await 那条(销管);
    expect(`${r.summary}${r.detail}`).not.toMatch(/[\d０-９]/);
    expect(r.summary).toContain("已隐藏");
    expect((await 那条(管)).detail).toContain("７５,０００．５");
  });
});
