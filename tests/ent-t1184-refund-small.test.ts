/**
 * T-1184 财务小包：跨月退款那句话、组织规则读坏了不连累撤回、别线公海的退款行。数据都是编的；时间用注入的固定毫秒数。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", async (原) => ({ ...(await 原<object>()), useRouter: () => ({ refresh() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 确认回款 } from "@/packs/finance/lib/proof-db";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import dayjs from "dayjs";
import { 改回清取消 } from "@/packs/finance/lib/board/cancel-revert";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 财务: 人, 别人: 人, 项目id = "";
const T0 = 1_900_000_000_000, 天 = 86_400_000;
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 开 = async (板块: boolean | undefined) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", 板块); await 写能力开关("finance-proof", true); await 写能力开关("invoice-by-amount", true); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); };
beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "ADMIN", "director"); 销售 = await 造人("s1", "SALES", "sales");
  财务 = await 造人("fin", "SALES", "admin"); 别人 = await 造人("s2", "SALES", "sales");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true); // 不开的话人人看全部
  await setSetting(可标已开票键, [财务.id]);
  const 客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造订单一", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "商机", node: "签订合同", contractAmount: 1000, contractCurrency: "CNY" } })).id;
  忘掉企业版范围();
  await 开(true);
  await 记启用时间(new Date(T0 - 天)); // 默认是开通后的新单
  invalidateSettingsCache();
});

afterEach(() => { vi.restoreAllMocks(); 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); 忘掉企业版范围(); });
afterAll(async () => { await prisma.$disconnect(); });

const 天数 = (n: number) => dayjs(T0 + n * 天).format("YYYY-MM-DD");
const 段 = (a: number, b: number) => ({ 条件: [{ 字段: "回款日期", 运算: "不早于", 值: 天数(a) }, { 字段: "回款日期", 运算: "不晚于", 值: 天数(b) }] });
const 问 = (u: 人, args: Record<string, unknown> = {}) => 以(u, () => TOOLS.find((t) => t.name === "query_records")!.run({ 表: "项目回款", ...args }, { userId: u.id, userName: u.name, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [] } as never));
type 答 = { 回款合计?: { 口径: string }; 退款明细?: Record<string, unknown>[]; 没有到账?: string };
const 造回款和退款 = async (退日: number) => {
  const p = await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: new Date(T0), currency: "CNY", amount: 600, userId: 销售.id, confirmedAt: new Date(T0) } });
  await prisma.entRefund.create({ data: { projectId: 项目id, kind: "退多付", paymentId: p.id, amount: 200, currency: "CNY", status: "已确认", byUserId: 销售.id, refundedAt: new Date(T0 + 退日 * 天), confirmedAt: new Date(T0 + 退日 * 天) } });
};
const 那句 = "退款算在原来到账的那天，不算在退款那天";

describe("跨月退款那句话：同月／跨月 × 谁在问", () => {
  it.each([["同月", 0], ["跨月", 45]])("%s退款：按回款日期问带这句，不按日期问不带", async (_名, 退日) => {
    await 造回款和退款(退日);
    for (const u of [财务, 销售]) {
      expect(((await 问(u, 段(-1, 1))).data as 答).回款合计!.口径).toContain(那句);
      expect(((await 问(u)).data as 答).回款合计!.口径).not.toContain(那句);
    }
    expect(((await 问(别人, 段(-1, 1))).data as 答).退款明细).toBeUndefined();
  });
});

describe("退款行：谁在看 × 客户在哪", () => {
  it.each([
    ["自己的", null, { 财务: true, 负责人: true, 平级: false }],
    ["公海本线", "内贸", { 财务: true, 负责人: true, 平级: false }],
    ["公海别线", "外贸", { 财务: false, 负责人: true, 平级: false }],
  ] as const)("客户%s", async (_名, 线, 应) => {
    await 造回款和退款(0);
    const { customerId } = await prisma.project.findUniqueOrThrow({ where: { id: 项目id } });
    if (线) {
      const 占位 = await prisma.user.create({ data: { email: 无负责人占位邮箱, name: "公海", title: "", role: "SALES", password: "x" } });
      await prisma.customer.update({ where: { id: customerId! }, data: { bizLine: 线, salesOwnerId: 占位.id } });
      await prisma.customerPool.create({ data: { customerId: customerId! } });
    }
    await prisma.entMember.updateMany({ data: { line: "内贸" } });
    await setSetting("enterprise.pool_by_line.on", true);
    invalidateSettingsCache(); 忘掉企业版范围();
    for (const [角, u] of [["财务", 财务], ["负责人", 销售], ["平级", 别人]] as const) {
      const d = (await 问(u)).data as 答;
      const 文 = JSON.stringify(d.退款明细 ?? []);
      expect([角, 文.includes("编造订单一"), 文.includes("200")]).toEqual([角, 应[角], 应[角]]);
    }
  });
});

describe("改回清取消读组织规则：好／坏／没设", () => {
  it.each([
    ["好", JSON.stringify({ 阶段: { 出口叫法: { 商机: [null, "编造叫法"] } } }), "编造叫法", 0],
    ["坏", "{坏", "商机丢单", 1],
    ["没设", null, "商机丢单", 0],
  ] as const)("组织规则%s：撤回照做成", async (_名, 值, 叫法, 警告数) => {
    await prisma.entProjectFinance.create({ data: { projectId: 项目id, cancelStatus: "已核", cancelKeepAmount: 3, cancelKeepCurrency: "CNY" } });
    if (值) await prisma.setting.upsert({ where: { key: "orgRules" }, update: { value: 值 }, create: { key: "orgRules", value: 值 } });
    const 警告 = vi.spyOn(console, "warn").mockImplementation(() => {});
    await 以(管, () => prisma.$transaction(async (tx) => { await tx.project.update({ where: { id: 项目id }, data: { result: "丢单" } }); await 改回清取消(tx, 项目id, new Date(T0)); }));
    expect(await prisma.entProjectFinance.findUniqueOrThrow({ where: { projectId: 项目id } })).toMatchObject({ cancelStatus: null, cancelKeepAmount: null });
    const 通知 = await prisma.entNotice.findMany({ where: { userId: 财务.id, dedupeKey: { startsWith: "platform-cancel-reopen:" } } });
    expect(通知.map((n) => n.title)).toEqual([`项目「编造订单一」取消后已改到「${叫法}」，取消金额已清掉`]);
    expect(警告.mock.calls.filter((c) => String(c[0]).includes("[改回清取消]"))).toHaveLength(警告数);
  });
});
