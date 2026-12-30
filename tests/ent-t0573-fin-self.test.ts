/**
 * T-0722（来源 #804 3703 实操）：财务名单里的只读管理员，确认「自己名下项目」的首款回款。
 * 读码无「不能确认自己名下」限制；这里用例证实：项目负责人和创建人都是他本人时，带有效凭证的人民币回款能确认，
 * 没凭证要先选（现金 / 凭证后补），选了 cash 成功。时间一律用注入的固定毫秒数。测试数据都是编的。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日 } from "./helpers/beijing-date";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 传凭证附件, 确认回款 } from "@/packs/finance/lib/proof-db";
import { 没凭证要选话, 不能确认回款话, 凭证关着话 } from "@/lib/project/proof-rules";
import { 默认组织规则 } from "@/lib/project/org-rules";
import { 改节点 } from "@/lib/project/db";
import { 记回款 } from "@/packs/finance/ui/projects/payment-actions";
import { 确认回款Action } from "@/packs/finance/ui/projects/id/proof-actions";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const T0 = 1_900_000_000_000;
/** permissions.ts 写死名单（开票列表财务）里的真 id 值之一；只当 id 字符串用，用户资料全是编的 */
const 名单财务id = [...开票列表财务][0];
let 财务: 人;
let 项目id = "";

const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 回款 = async (金额 = 100) => (await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: new Date(T0), currency: "CNY", amount: 金额, userId: 财务.id } })).id;
const 文件 = () => ({ name: "回单.png", mime: "image/png", 字节: new Uint8Array([137, 80, 78, 71, 1, 2, 3]) });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const u = await prisma.user.create({ data: { id: 名单财务id, email: "fin-self@x", name: "测试财务乙", title: "财务", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "admin" } }); // 只读管理员
  财务 = { id: u.id, name: u.name, email: "fin-self@x", role: "SALES", title: "财务", avatar: null };
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  await 写能力开关("finance-mgmt", true);
  await 写能力开关("finance-proof", true);
  await 写能力开关("invoice-by-amount", true);
  const c = await prisma.customer.create({ data: { name: "编造客户乙", phone: "13900000022", salesOwnerId: 财务.id } });
  项目id = (await prisma.project.create({ data: { name: "编造订单乙", customerId: c.id, ownerId: 财务.id, creatorId: 财务.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY" } })).id;
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("T-0722 财务名单里的只读管理员确认自己名下项目的首款回款", () => {
  it("带有效凭证的人民币回款：确认成功、确认时刻非空、留痕 payment-confirm", async () => {
    const 款 = await 回款();
    const 传 = await 以(财务, () => 传凭证附件({ ...财务 }, { paymentId: 款 }, 文件()));
    expect(传, JSON.stringify(传)).toMatchObject({ ok: true });
    const r = await 以(财务, () => 确认回款({ ...财务 }, 款, new Date(T0 + 1000)));
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true, 变了: true, 确认人: 财务.id, 确认时刻: new Date(T0 + 1000).toISOString() });
    const 行 = await prisma.entProjectPayment.findUnique({ where: { id: 款 } });
    expect(行?.confirmedAt).not.toBeNull();
    expect(行?.noProofKind).toBeNull();
    const 痕 = await prisma.auditLog.findMany({ where: { action: "payment-confirm" } });
    expect(痕).toHaveLength(1);
    expect(痕[0]).toMatchObject({ userId: 财务.id, at: new Date(T0 + 1000) });
  });
  it("没凭证：不带选择返回要选话、没确认；带 cash 成功并记 noProofKind", async () => {
    const 款 = await 回款();
    const 拒 = await 以(财务, () => 确认回款({ ...财务 }, 款, new Date(T0 + 1000)));
    expect(拒).toEqual({ ok: false, error: 没凭证要选话 });
    expect((await prisma.entProjectPayment.findUnique({ where: { id: 款 } }))?.confirmedAt).toBeNull();
    const 成 = await 以(财务, () => 确认回款({ ...财务 }, 款, new Date(T0 + 2000), "cash"));
    expect(成, JSON.stringify(成)).toMatchObject({ ok: true, 变了: true, 确认人: 财务.id });
    expect(await prisma.entProjectPayment.findUnique({ where: { id: 款 } })).toMatchObject({ noProofKind: "cash", confirmedById: 财务.id });
  });
});

const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  忘掉企业版范围(); invalidateSettingsCache();
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
/** 换负责人（客户、项目都归他），停在首款到账 */
const 归 = async (u: 人) => {
  const p = await prisma.project.update({ where: { id: 项目id }, data: { ownerId: u.id, creatorId: u.id, phase: "商机", node: "首款到账", signDate: new Date(T0) } });
  await prisma.customer.update({ where: { id: p.customerId! }, data: { salesOwnerId: u.id } });
  忘掉企业版范围();
};
const 推 = (u: 人) => 以(u, () => 改节点(u, 项目id, { phase: "订单", node: "生产备货", result: null }));
const 开推进 = async () => { await setSetting("orgRules", { ...默认组织规则, 节点推进: { 开: true, 必填: { 生产备货: ["备货状态"] }, 生效于: null, 范围: "全部" } }); invalidateSettingsCache(); };
const 没确认 = async (款: string) => {
  expect(await prisma.entProjectPayment.findUnique({ where: { id: 款 } })).toMatchObject({ confirmedAt: null, confirmedById: null, noProofKind: null });
  expect(await prisma.auditLog.count({ where: { action: "payment-confirm" } })).toBe(0);
};

describe("T-0722 补：真入口、管理员、不该能的人、开关关着", () => {
  it("没凭证选「凭证后补」：成功，记 later", async () => {
    const 款 = await 回款();
    expect(await 以(财务, () => 确认回款({ ...财务 }, 款, new Date(T0 + 1000), "later"))).toMatchObject({ ok: true, 变了: true, 确认人: 财务.id });
    expect(await prisma.entProjectPayment.findUnique({ where: { id: 款 } })).toMatchObject({ noProofKind: "later", confirmedById: 财务.id });
  });
  it("走页面的两个 Action：财务给自己名下停在首款到账的项目记首款、再确认，都成功，节点不动", async () => {
    await 开推进(); await 归(财务);
    const 记 = await 以(财务, () => 记回款(项目id, { paidAt: 北京日(new Date(T0)), currency: "CNY", amount: 100 }));
    expect(记, JSON.stringify(记)).toMatchObject({ ok: true });
    const 款 = (记 as { id: string }).id;
    const 确 = await 以(财务, () => 确认回款Action(款, "cash"));
    expect(确, JSON.stringify(确)).toEqual({ ok: true, 变了: true });
    expect(await prisma.entProjectPayment.findUnique({ where: { id: 款 } })).toMatchObject({ userId: 财务.id, confirmedById: 财务.id, noProofKind: "cash" });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 项目id } })).node).toBe("首款到账");
    expect(await prisma.projectNodeLog.count({ where: { projectId: 项目id } })).toBe(0);
  });
  it("系统管理员自己名下：确认前自己推节点被财务项拦，确认自己名下的成功，再推就过", async () => {
    await 开推进();
    const 管 = await 造人("dir", "测试管乙", "ADMIN", "director"); await 归(管);
    const 款 = await 回款();
    const 拦 = await 推(管);
    expect(拦).toMatchObject({ ok: false }); expect((拦 as { error: string }).error).toContain("首款回款财务确认");
    expect(await 以(管, () => 确认回款({ ...管 }, 款, new Date(T0 + 1000), "cash"))).toMatchObject({ ok: true, 变了: true, 确认人: 管.id });
    expect(await 推(管)).toMatchObject({ ok: true, 变了: true });
  });
  it.each([["销售", "sales"], ["销售管理", "sales_manager"]])("负责人是%s（不在财务名单）：确认自己名下的被拒，库没变", async (_字, 角色) => {
    const u = await 造人("own", "测试负责人乙", "SALES", 角色); await 归(u);
    const 款 = await 回款();
    expect(await 以(u, () => 确认回款({ ...u }, 款, new Date(T0 + 1000), "cash"))).toEqual({ ok: false, error: 不能确认回款话 });
    await 没确认(款);
  });
  it("只加进设置名单、不在写死名单的只读管理员：确认自己名下的被拒", async () => {
    const u = await 造人("ro", "测试只读乙", "SALES", "admin"); await 归(u);
    await setSetting(可标已开票键, [财务.id, u.id]); invalidateSettingsCache(); 忘掉企业版范围();
    const 款 = await 回款();
    expect(await 以(u, () => 确认回款({ ...u }, 款, new Date(T0 + 1000), "cash"))).toEqual({ ok: false, error: 不能确认回款话 });
    await 没确认(款);
  });
  it("「财务确认」关着：财务确认自己名下的回「凭证和确认还没打开」，库没变没留痕；首款到账不被财务项拦", async () => {
    await 开推进(); await 写能力开关("finance-proof", false);
    await 归(财务);
    const 款 = await 回款();
    expect(凭证关着话).toBe("凭证和确认还没打开");
    expect(await 以(财务, () => 确认回款Action(款, "cash"))).toEqual({ ok: false, error: 凭证关着话 });
    await 没确认(款);
    const 销售 = await 造人("s", "测试销售乙", "SALES", "sales"); await 归(销售);
    expect(await 推(销售)).toMatchObject({ ok: true, 变了: true });
  });
});
