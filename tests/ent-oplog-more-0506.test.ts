/**
 * T-0506 设置 › 操作日志「费用字段改动」翻到 20 页上限后的「加载更早的」：服务端截止游标（读操作日志页 / 加载更早费用日志Action）。
 * 数据全编造，时钟固定注入；不依赖真实今天。界面按钮见 ent-oplog-more-0506.ui.test.ts。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 写能力开关 } from "@/lib/capability-store";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 加费用字段 } from "@/packs/finance/lib/fee-fields-admin";
import { 费用值动作, 费用日志翻页上限 } from "@/packs/finance/lib/fee-values";
import { 读操作日志页, 日志取数上限 } from "@/lib/enterprise/log-read";
import { 规则 } from "@/lib/enterprise/rules";
import { 日志范围of } from "@/lib/enterprise/log-scope";
import { 权限组织 } from "@/lib/enterprise/org";
import { 加载更早费用日志Action } from "@/app/(app)/settings/audit-fee-more-actions";

const 固定 = new Date(1_700_000_000_000);
type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line: null, deptId: null } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
let 管理: 人, 销管: 人, 别人: 人, 项目: string, 字段: string;

/** 造 n 条费用改动日志：谁、从第几秒往前排（越大越旧） */
const 造日志 = (谁: 人, n: number, 起秒: number, 标 = "x") => prisma.auditLog.createMany({ data: Array.from({ length: n }, (_, i) => ({ userId: 谁.id, userName: 谁.name, action: 费用值动作, entity: "Project", entityId: 项目, at: new Date(固定.getTime() - (起秒 + i) * 1000), summary: `${标}${起秒 + i}`, detail: JSON.stringify({ 字段Id: 字段 }) })) });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管理 = await 造人("adm", "ADMIN", "ADMIN", "director");
  销管 = await 造人("mgr", "测试销管", "SALES", "sales_mgr");
  别人 = await 造人("oth", "测试别人", "SALES", "sales");
  await setSetting("business", { projectMode: true });
  await 写能力开关("finance-mgmt", true);
  invalidateSettingsCache();
  const c = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销管.id } })).id;
  项目 = (await prisma.project.create({ data: { name: "编造订单甲", customerId: c, ownerId: 销管.id, creatorId: 销管.id, amount: 10, phase: "订单", node: "合同签订", currency: "CNY" } as never })).id;
  const r = await 以谁的身份(管理.id, () => 加费用字段(管理, { name: "物流费用", fillRoles: ["sales_mgr"] }, 固定));
  if (!r.ok) throw new Error(r.error);
  字段 = r.id;
  忘掉企业版范围();
  mocks.user = { ...销管 };
});
afterEach(async () => { await 写能力开关("finance-mgmt", undefined); vi.unstubAllEnvs(); invalidateSettingsCache(); });

const 看 = async (u: 人) => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, async () => 读操作日志页(日志范围of(u, await 权限组织(), u.role === "ADMIN"), u)); };

describe("加载更早的：服务端游标", () => {
  it("没翻到上限：不给游标（不出按钮）", async () => {
    await 造日志(销管, 3, 1);
    const r = await 看(销管);
    expect(r.行们.filter((x) => x.action === 费用值动作)).toHaveLength(3);
    expect(r.更早).toBeNull();
  });

  it("上限之内都是别人的记录：翻满 20 页后给游标；点一次多一批、不重复；到底游标消失", async () => {
    // 最新的 20 页 × 200 条全是别人的（范围外，被筛掉），再往旧 120 条是销管自己的
    await 造日志(别人, 费用日志翻页上限 * 日志取数上限, 1, "他");
    await 造日志(销管, 120, 费用日志翻页上限 * 日志取数上限 + 1, "我");
    const 首 = await 看(销管);
    expect(首.行们.filter((x) => x.action === 费用值动作)).toHaveLength(0);
    expect(首.更早).not.toBeNull();
    const 第一 = await 加载更早费用日志Action(首.更早!.at, 首.更早!.id);
    expect(第一.ok && 第一.行们.length).toBe(50);
    expect(第一.ok && 第一.更早).not.toBeNull();
    const 第二 = await 加载更早费用日志Action((第一 as { 更早: { at: string; id: string } }).更早.at, (第一 as { 更早: { at: string; id: string } }).更早.id);
    const 第三 = await 加载更早费用日志Action((第二 as { 更早: { at: string; id: string } }).更早.at, (第二 as { 更早: { at: string; id: string } }).更早.id);
    if (!第一.ok || !第二.ok || !第三.ok) throw new Error("应都成功");
    const ids = [...第一.行们, ...第二.行们, ...第三.行们].map((x) => x.id);
    expect(ids).toHaveLength(120);
    expect(new Set(ids).size).toBe(120); // 不重复
    expect(第一.行们[0].summary).toBe(`我${费用日志翻页上限 * 日志取数上限 + 1}`); // 紧接着上限那一页往旧
    expect(第三.更早).toBeNull(); // 到底
  });

  /** 3703 的真实形态：企业版「按组织看客户」规则开着，库层先把 操作日志 按人限在 本人 + 下属（team-scope.ts AuditLog = userId 限定），范围外的人的行根本取不到、不占翻页名额 */
  const 开组织规则 = async () => { await prisma.setting.create({ data: { key: 规则.按组织看客户.key, value: JSON.stringify(true) } }); invalidateSettingsCache(); 忘掉企业版范围(); };
  const 他的行 = (n: number) => prisma.auditLog.createMany({ data: Array.from({ length: n }, (_, i) => ({ userId: 别人.id, userName: 别人.name, action: 费用值动作, entity: "Project", entityId: 项目, at: new Date(固定.getTime() - 1000 * Math.floor(i / 50)), summary: `他${i}`, detail: JSON.stringify({ 字段Id: 字段 }) })) });

  it("T-0506 3703 复盘：规则开着时范围外 4100 条较新费用改动被库层挡掉、不占翻页名额，本人 20 条第一页就取全，不需要「加载更早的」", async () => {
    await 开组织规则();
    await 他的行(4100);
    await 造日志(销管, 20, 5000, "我");
    const 首 = await 看(销管);
    expect(首.行们.filter((x) => x.action === 费用值动作)).toHaveLength(20);
    expect(首.更早).toBeNull();
  });

  it("T-0506 3703 复盘：按钮真正需要的数据——本人先有 20 页（4000 条）看不到的费用改动（项目金额看不到），可见的 20 条在更旧处：首屏给游标，加载后取全、再点到「没有更多了」", async () => {
    await 开组织规则();
    const 他的客户 = (await prisma.customer.create({ data: { name: "编造客户二", phone: "13900000002", salesOwnerId: 别人.id } })).id;
    const 看不到的项目 = (await prisma.project.create({ data: { name: "编造订单乙", customerId: 他的客户, ownerId: 别人.id, creatorId: 别人.id, amount: 10, phase: "订单", node: "合同签订", currency: "CNY" } as never })).id;
    await prisma.auditLog.createMany({ data: Array.from({ length: 费用日志翻页上限 * 日志取数上限 }, (_, i) => ({ userId: 销管.id, userName: 销管.name, action: 费用值动作, entity: "Project", entityId: 看不到的项目, at: new Date(固定.getTime() - 1000 * Math.floor(i / 50)), summary: `藏${i}`, detail: JSON.stringify({ 字段Id: 字段 }) })) });
    await 造日志(销管, 20, 5000, "我");
    const 首 = await 看(销管);
    expect(首.行们.filter((x) => x.action === 费用值动作)).toHaveLength(0);
    expect(首.更早).not.toBeNull();
    const r = await 加载更早费用日志Action(首.更早!.at, 首.更早!.id);
    if (!r.ok) throw new Error("应成功");
    expect(r.行们).toHaveLength(20);
    expect(r.更早).toBeNull();
  });

  it("近期普通操作满 200 条把可见费用改动全截掉：游标取合并后最后一行，往前取回被截的费用行（撤改动红）", async () => {
    // 200 条比费用改动更新的普通日志（自己的），再往旧 4 条费用改动
    await prisma.auditLog.createMany({ data: Array.from({ length: 日志取数上限 }, (_, i) => ({ userId: 销管.id, userName: 销管.name, action: "update", entity: "Customer", entityId: "c", at: new Date(固定.getTime() + (i + 1) * 1000), summary: `普通${i}` })) });
    await 造日志(销管, 4, 1, "费");
    const 首 = await 看(销管);
    expect(首.行们.filter((x) => x.action === 费用值动作)).toHaveLength(0);
    expect(首.更早).not.toBeNull(); // 没翻满上限也要给游标，否则被截的永远看不到
    const r = await 加载更早费用日志Action(首.更早!.at, 首.更早!.id);
    if (!r.ok) throw new Error("应成功");
    expect(r.行们.map((x) => x.summary)).toEqual(["费1", "费2", "费3", "费4"]);
  });

  it("同上但费用查询翻满上限：游标仍取合并后最后一行，不跳过被截的费用行", async () => {
    await prisma.auditLog.createMany({ data: Array.from({ length: 日志取数上限 }, (_, i) => ({ userId: 销管.id, userName: 销管.name, action: "update", entity: "Customer", entityId: "c", at: new Date(固定.getTime() + (i + 1) * 1000), summary: `普通${i}` })) });
    await 造日志(销管, 3, 1, "费");
    await 造日志(别人, 费用日志翻页上限 * 日志取数上限, 10, "他");
    const 首 = await 看(销管);
    const r = await 加载更早费用日志Action(首.更早!.at, 首.更早!.id);
    if (!r.ok) throw new Error("应成功");
    expect(r.行们.map((x) => x.summary).slice(0, 3)).toEqual(["费1", "费2", "费3"]);
  });

  it("无权限角色：普通销售回「没有权限查看操作日志」，一条都不给", async () => {
    await 造日志(销管, 3, 1);
    mocks.user = { ...别人 };
    忘掉企业版范围();
    expect(await 加载更早费用日志Action(new Date(固定.getTime()).toISOString(), "zzz")).toEqual({ ok: false, error: "没有权限查看操作日志" });
    expect((await 看(别人)).更早).toBeNull();
  });

  it("系统管理员范围是全部：费用改动本就整批在最近 200 条里，这个入口回空；参数不合法被拦", async () => {
    mocks.user = { ...管理 };
    忘掉企业版范围();
    expect(await 加载更早费用日志Action(固定.toISOString(), "zzz")).toEqual({ ok: true, 行们: [], 更早: null });
    mocks.user = { ...销管 };
    忘掉企业版范围();
    expect(await 加载更早费用日志Action("不是时间", "zzz")).toMatchObject({ ok: false });
    expect(await 加载更早费用日志Action(固定.toISOString(), "")).toMatchObject({ ok: false });
  });
});
