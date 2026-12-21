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
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 传凭证附件, 确认回款 } from "@/lib/project/proof-db";
import { 没凭证要选话 } from "@/lib/project/proof-rules";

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
