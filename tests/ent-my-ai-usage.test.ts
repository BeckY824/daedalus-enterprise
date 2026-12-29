/**
 * T-0765 我的 AI 用量：每个人只看自己的次数。时钟全部注入，期望值跟着输入算。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as unknown, 读坏: false }));
vi.mock("@/lib/enterprise/my-ai-usage", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/my-ai-usage")>();
  return { ...m, 我的AI用量: async (...a: Parameters<typeof m.我的AI用量>) => { if (mocks.读坏) throw new Error("读坏了"); return m.我的AI用量(...a); } };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({
  ...(await 原<typeof import("@/lib/auth")>()),
  requireUser: async () => mocks.user,
  getCurrentUser: async () => mocks.user,
  getSessionUser: async () => mocks.user,
}));

import { PrismaClient } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { beijingDay } from "@/lib/business-clock";
import { recordAiUse } from "@/lib/ai-usage";
import { 我的AI用量, 用量条件, type 我的用量 } from "@/lib/enterprise/my-ai-usage";
import SettingsBody from "@/app/(app)/settings/SettingsBody";

const 时 = 3_600_000;
const 天 = 24 * 时;
const 零点 = (日: string) => new Date(`${日}T00:00:00+08:00`);
/** 远期某个月的北京 1 号零点；从它往前后推，不写死日历日 */
const 月初 = 零点(`${beijingDay(new Date(40_000 * 天)).slice(0, 7)}-01`);
const 记 = (userId: string, 键: string, at: Date, action = "ai_use") =>
  prisma.auditLog.create({ data: { userId, userName: userId, action, entity: "Ai", entityId: 键, summary: "x", at } });

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { mocks.读坏 = false; vi.unstubAllEnvs(); });

describe("我的AI用量", () => {
  const 现在 = new Date(月初.getTime() + 19 * 天 + 1.5 * 时); // 20 号北京 01:30（UTC 还是 19 号）

  it("只数自己的 ai_use：别人的、别的动作都不混进来；按功能分，0 次的不列", async () => {
    await 记("甲", "ask", 现在);
    await 记("甲", "ask", new Date(现在.getTime() - 时));
    await 记("甲", "brief", 现在);
    await 记("甲", "ask", 现在, "ai_call");
    for (let i = 0; i < 5; i++) await 记("乙", "paste", 现在);
    const r = await 我的AI用量({ id: "甲" }, 现在);
    expect(r.本月).toBe(3);
    expect(r.功能).toEqual([{ 名: "问数据", 次: 2 }, { 名: "智能总结", 次: 1 }]);
    expect(r.每天.reduce((s, d) => s + d.次, 0)).toBe(3);
    // 只回次数：没有点数、token、模型、费用、人
    expect(Object.keys(r).sort()).toEqual(["功能", "本月", "每天"].sort());
  });

  it("北京零点分天：差一毫秒算两天；窗口正好 14 天、今天在最后", async () => {
    const 今零 = 零点(beijingDay(现在));
    await 记("甲", "ask", 今零);
    await 记("甲", "ask", new Date(今零.getTime() - 1));
    await 记("甲", "ask", new Date(今零.getTime() - 13 * 天)); // 第 14 天的零点：在
    await 记("甲", "ask", new Date(今零.getTime() - 13 * 天 - 1)); // 再早一毫秒：不在 14 天里，仍在本月
    const r = await 我的AI用量({ id: "甲" }, 现在);
    expect(r.每天).toHaveLength(14);
    expect(r.每天.map((d) => d.日)).toEqual(Array.from({ length: 14 }, (_, i) => beijingDay(new Date(今零.getTime() - (13 - i) * 天))));
    expect(r.每天.map((d) => d.次)).toEqual([1, ...Array(11).fill(0), 1, 1]);
    expect(r.本月).toBe(4);
  });

  it("跨月：上月最后一毫秒不进本月，但在最近 14 天里", async () => {
    const 二号 = new Date(月初.getTime() + 天 + 时);
    await 记("甲", "ask", 月初);
    await 记("甲", "parse", new Date(月初.getTime() - 1));
    const r = await 我的AI用量({ id: "甲" }, 二号);
    expect(r.本月).toBe(1);
    expect(r.功能).toEqual([{ 名: "问数据", 次: 1 }]);
    expect(r.每天.slice(-3).map((d) => d.次)).toEqual([1, 1, 0]);
    // 北京 1 号 00:30（UTC 还是上月）：本月从 0 起
    const 刚跨月 = await 我的AI用量({ id: "甲" }, new Date(月初.getTime() - 1));
    expect(刚跨月.功能).toEqual([{ 名: "跟进速记", 次: 1 }]);
  });

  it("没用过：全 0；不认识的功能键归「其他」", async () => {
    await 记("乙", "ask", 现在);
    expect(await 我的AI用量({ id: "甲" }, 现在)).toMatchObject({ 本月: 0, 功能: [] });
    await 记("甲", "toString", 现在);
    expect((await 我的AI用量({ id: "甲" }, 现在)).功能).toEqual([{ 名: "其他", 次: 1 }]);
  });

  it("查询走 ai_use 的部分索引，不按 userId 翻这个人的全部日志", async () => {
    const db = new PrismaClient({ log: [{ emit: "event", level: "query" }] });
    try {
      const 句们: string[] = [];
      db.$on("query", (e) => { 句们.push(e.query); });
      await db.auditLog.findMany({ where: 用量条件("甲", 月初, 现在), select: { entityId: true, at: true } });
      await vi.waitFor(() => expect(句们.length).toBe(1));
      const 计划 = await db.$queryRawUnsafe<{ detail: string }[]>(`EXPLAIN QUERY PLAN ${句们[0]}`, "ai_use", 月初, 现在, "甲", -1, 0);
      expect(计划.map((x) => x.detail).join(" | ")).toContain("AuditLog_ai_use_at_idx");
    } finally { await db.$disconnect(); }
  });

  it("截图识字、外部助手取数没用到我们的模型：不进本月、按功能、每天", async () => {
    for (let i = 0; i < 12; i++) await 记("甲", "shot", 现在);
    for (let i = 0; i < 3; i++) await 记("甲", "mcp", 现在);
    expect(await 我的AI用量({ id: "甲" }, 现在)).toMatchObject({ 本月: 0, 功能: [] });
    await 记("甲", "ask", 现在);
    const r = await 我的AI用量({ id: "甲" }, 现在);
    expect(r.本月).toBe(1);
    expect(r.功能).toEqual([{ 名: "问数据", 次: 1 }]);
    expect(r.每天.reduce((s, d) => s + d.次, 0)).toBe(1);
  });

  it("切换视图：认真实登录的人，不是被看的人", async () => {
    await 记("老板", "ask", 现在);
    await 记("甲", "parse", 现在);
    expect((await 我的AI用量({ id: "甲", 视图由: { id: "老板" } }, 现在)).功能).toEqual([{ 名: "问数据", 次: 1 }]);
  });
});

describe("设置页给谁看什么", () => {
  const 建 = async (名: string, bizRole: string, managerId: string | null = null) => {
    const u = await prisma.user.create({ data: { email: `${名}@t`, name: 名, title: "", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole, managerId } });
    return { id: u.id, name: u.name, email: u.email, role: u.role, title: "", avatar: null };
  };
  const 开 = async (user: unknown) => {
    mocks.user = user;
    忘掉企业版范围();
    // SettingsBody 外面包了「系统管理员提供」，真正发给页面的数据在里面的 SettingsView 上
    return ((await SettingsBody()) as { props: { children: { props: Record<string, unknown> } } }).props.children.props;
  };

  it("带会话身份、「按组织看客户」开着：普通销售、切换视图的管理员、没业务角色的人都数得到自己的，数不到别人的", async () => {
    await setSetting("enterprise.rule.org_scope", true);
    const 管 = await 建("管", "director");
    const 销管 = await 建("销管", "sales_mgr");
    const 销 = await 建("销", "sales", 销管.id);
    const 无 = await prisma.user.create({ data: { email: "无@t", name: "无", title: "", role: "SALES", password: "x" } });
    忘掉企业版范围();
    const 现在 = new Date(月初.getTime() + 19 * 天);
    for (const [id, 键, 次] of [[管.id, "ask", 1], [销管.id, "brief", 2], [销.id, "parse", 3], [无.id, "paste", 4]] as const) for (let i = 0; i < 次; i++) await 记(id, 键, 现在);
    // 范围层真的在起作用：同一身份直接查，看不到不归自己管的人
    expect(await 以谁的身份(销.id, () => prisma.auditLog.count({ where: { action: "ai_use" } }))).toBe(3);
    const 看 = (身份: string, me: Parameters<typeof 我的AI用量>[0]) => 以谁的身份(身份, () => 我的AI用量(me, 现在)).then((r) => r.功能);
    expect(await 看(销.id, 销)).toEqual([{ 名: "跟进速记", 次: 3 }]);
    expect(await 看(销管.id, 销管)).toEqual([{ 名: "智能总结", 次: 2 }]); // 上级也只有自己的，没有下属的
    expect(await 看(销.id, { ...销, 视图由: { id: 管.id } })).toEqual([{ 名: "问数据", 次: 1 }]);
    expect(await 看(无.id, 无)).toEqual([{ 名: "粘成表格", 次: 4 }]);
  });

  it("全公司合计只发给看得到「AI 接入」的人：销售、销售管理收到的数据里没有", async () => {
    const 管 = await 建("管", "director");
    const 销管 = await 建("销管", "sales_mgr");
    const 销 = await 建("销", "sales", 销管.id);
    await recordAiUse(管, "ask", "问");
    for (const 人 of [销, 销管]) {
      const p = await 开(人);
      expect(p.isAdmin).toBe(false);
      expect(p.aiUsage).toEqual([]);
    }
    expect((await 开(管)).aiUsage).not.toEqual([]);
  });

  it("用量读失败：设置页照常打开，这一块标「读不出」而不是 0", async () => {
    const 销 = await 建("销", "sales");
    mocks.读坏 = true;
    const p = await 开(销);
    expect(p.我的AI用量).toBe("读不出");
    expect(p.isAdmin).toBe(false);
  });

  it("销售、上级、系统管理员各看到自己的次数；切换视图看到的是真实登录人的；不是企业版没有这一块", async () => {
    const 管 = await 建("管", "director");
    const 销管 = await 建("销管", "sales_mgr");
    const 销 = await 建("销", "sales", 销管.id);
    for (const [人, 次] of [[管, 1], [销管, 2], [销, 3]] as const) for (let i = 0; i < 次; i++) await recordAiUse(人, "ask", "问");
    // 记录和打开页面只隔几毫秒，数据库的钟偶尔比这边快 1 毫秒，最后一条会被当成还没发生：都挪早 1 秒
    const { at } = await prisma.auditLog.findFirstOrThrow({ where: { action: "ai_use" }, orderBy: { at: "asc" } });
    await prisma.auditLog.updateMany({ where: { action: "ai_use" }, data: { at: new Date(at.getTime() - 1000) } });
    const 本月 = (p: Record<string, unknown>) => (p.我的AI用量 as 我的用量 | null)?.本月;
    const 销页 = await 开(销);
    expect(本月(销页)).toBe(3);
    expect(销页.isAdmin).toBe(false);
    expect(销页.用量明细).toBeUndefined();
    expect(本月(await 开(销管))).toBe(2);
    const 管页 = await 开(管);
    expect(本月(管页)).toBe(1);
    expect(管页.isAdmin).toBe(true); // 「AI 接入」里原来的全员合计照旧
    expect((管页.aiUsage as { feature: string; count: number }[]).find((x) => x.feature === "ask")?.count).toBe(6);
    expect(本月(await 开({ ...销, 视图由: { id: 管.id, name: 管.name } }))).toBe(1);
    vi.stubEnv("CRM_ENTERPRISE", "0");
    expect((await 开(销)).我的AI用量).toBeNull();
  });
});
