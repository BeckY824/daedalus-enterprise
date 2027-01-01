/** 通过时附一句（T-1853 乙三甲）：合同变更、退款、开票申请、确认回款。数据都是编的 */
import { 北京日 } from "./helpers/beijing-date";
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 能力表 } from "@/lib/capability";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 发起变更, 审变更 } from "@/packs/finance/lib/board/contract-change-db";
import { 确认退款 } from "@/packs/finance/lib/board/refund-db";
import { 建发票, 确认回款 } from "@/packs/finance/lib/proof-db";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 销售: 人, 财务: 人, 项目id = "", 合同id = "";
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 现在 = new Date(1_700_020_000_000);

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  销售 = await 造人("s1", "SALES", "sales"); 财务 = await 造人("fin", "SALES", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务.id]);
  const 客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造订单一", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", contractAmount: 100, currency: "CNY" } })).id;
  合同id = (await prisma.entProjectContract.create({ data: { projectId: 项目id, kind: "主合同", amount: 100, currency: "CNY" } })).id;
  忘掉企业版范围();
  await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", true); await 写能力开关(能力表.多合同, true); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

const 通知正文 = async (kind: string) => (await prisma.entNotice.findMany({ where: { userId: 销售.id, kind } })).map((n) => n.body ?? "");

describe("合同变更同意附一句", () => {
  const 起 = async () => {
    const r = await 以(销售, () => 发起变更(销售, 项目id, { kind: "改金额", contractId: 合同id, amount: 200, currency: "CNY", reason: "客户加量" }, 现在));
    expect(r).toMatchObject({ ok: true });
    return (r as { id: string }).id;
  };
  const 同意 = (id: string, 附言?: string) => 以(财务, () => 审变更(财务, id, { 同意: true, 附言, 看到的: "待审" }, 现在));
  const 记 = async () => JSON.parse((await prisma.auditLog.findFirstOrThrow({ where: { action: "contract-change-review" } })).detail!);

  it("附了一句：操作记录和给申请人的通知都带上，号码打码", async () => {
    const id = await 起();
    expect(await 同意(id, "签完发我 13912345678")).toMatchObject({ ok: true });
    expect((await 记()).附言).toBe("签完发我 13912345678");
    const 文 = (await 通知正文("合同变更")).join("|");
    expect(文).toContain("附言：签完发我");
    expect(文).not.toContain("13912345678");
  });
  it("没写：照样同意，操作记录没有附言键，通知没有正文；超过 100 字拒且状态不变", async () => {
    const id = await 起();
    expect(await 同意(id, "字".repeat(101))).toMatchObject({ ok: false, error: "附的话最多 100 字" });
    expect((await prisma.entContractChange.findUniqueOrThrow({ where: { id } })).status).toBe("待审");
    expect(await 同意(id, "  ")).toMatchObject({ ok: true });
    expect(await 记()).not.toHaveProperty("附言");
    expect((await 通知正文("合同变更")).join("")).toBe("");
  });
});

describe("确认退款附一句", () => {
  /** 一张待确认退款单：合同 100、到账 150，多收 50；登记人可以不是项目负责人 */
  const 造单 = async (登记人: string) => {
    const 款 = await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: 现在, currency: "CNY", amount: 150, userId: 销售.id, confirmedAt: 现在, confirmedById: 财务.id } });
    return (await prisma.entRefund.create({ data: { projectId: 项目id, kind: "退多付", paymentId: 款.id, amount: 50, currency: "CNY", reason: "编造：多付了", byUserId: 登记人 } })).id;
  };
  const 确认 = (id: string, 附言?: string) => 以(财务, () => 确认退款(财务, id, 现在, undefined, 附言));
  const 单状态 = async (id: string) => (await prisma.entRefund.findUniqueOrThrow({ where: { id } })).status;
  const 确认日志 = async () => JSON.stringify(await prisma.auditLog.findMany({ where: { action: "refund-confirm" } }));

  it("附了一句：操作记录和给申请人的通知都带上，号码打码", async () => {
    const id = await 造单(销售.id);
    expect(await 确认(id, "  周五到账，问 13912345678  ")).toMatchObject({ ok: true });
    expect(await 确认日志()).toContain("周五到账，问 13912345678");
    const 正文 = await 通知正文("财务待办");
    expect(正文).toHaveLength(1);
    expect(正文[0]).toMatch(/^请到项目页查看。 附言：周五到账，问 /);
    expect(正文[0]).not.toContain("13912345678");
  });

  it("超过 100 字拒且状态不变；没写照旧，操作记录没有附言键", async () => {
    const id = await 造单(销售.id);
    expect(await 确认(id, "长".repeat(101))).toEqual({ ok: false, error: "附的话最多 100 字" });
    expect(await 单状态(id)).toBe("待确认");
    expect(await 确认(id)).toMatchObject({ ok: true });
    expect(await 确认日志()).not.toContain("附言");
    expect(await 通知正文("财务待办")).toEqual(["请到项目页查看。"]);
  });

  it("登记人不是负责人：写了附言才给 TA 另发一条", async () => {
    const 登 = await 造人("s3", "ADMIN", "director");
    const 给登 = () => prisma.entNotice.findMany({ where: { userId: 登.id, kind: "财务待办" } });
    expect(await 确认(await 造单(登.id))).toMatchObject({ ok: true });
    expect(await 给登()).toHaveLength(0);
    await prisma.entRefund.deleteMany({});
    expect(await 确认(await 造单(登.id), "已打款")).toMatchObject({ ok: true });
    expect((await 给登()).map((n) => n.body)).toEqual(["请到项目页查看。 附言：已打款"]);
  });
});

describe("处理开票申请附一句", () => {
  const 造申请 = async () => {
    await 写能力开关("invoice-by-amount", true); await 写能力开关("finance-proof", true); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
    await prisma.entProjectFinance.create({ data: { projectId: 项目id, invoiceWish: "要票" } });
    return (await prisma.entInvoiceRequest.create({ data: { projectId: 项目id, title: "编造抬头", invoiceKind: "普票", amount: 100, currency: "CNY", byUserId: 销售.id } })).id;
  };
  const 录 = (askId: string, 附言?: string) => 以(财务, () => 建发票(财务, 项目id, { amount: 100, currency: "CNY", invoiceDate: 北京日(现在), invoiceNo: "A0001", askId, 附言 }));
  const 记 = async () => JSON.parse((await prisma.auditLog.findFirstOrThrow({ where: { action: "invoice-create" } })).detail!);

  it("附了一句：操作记录和给申请人的通知都带上，号码打码", async () => {
    const id = await 造申请();
    expect(await 录(id, "  原件已寄，问 13912345678  ")).toMatchObject({ ok: true });
    expect((await 记()).附言).toBe("原件已寄，问 13912345678");
    const 正文 = await 通知正文("财务待办");
    expect(正文).toHaveLength(1);
    expect(正文[0]).toMatch(/^请到项目页查看。 附言：原件已寄，问 /);
    expect(正文[0]).not.toContain("13912345678");
  });
  it("超过 100 字拒且申请还是待开；没写：照样开，操作记录没有附言键，通知正文照旧", async () => {
    const id = await 造申请();
    expect(await 录(id, "字".repeat(101))).toMatchObject({ ok: false, error: "附的话最多 100 字" });
    expect((await prisma.entInvoiceRequest.findUniqueOrThrow({ where: { id } })).status).toBe("待开");
    expect(await prisma.entProjectInvoice.count()).toBe(0);
    expect(await 录(id, "  ")).toMatchObject({ ok: true });
    expect(await 记()).not.toHaveProperty("附言");
    expect(await 通知正文("财务待办")).toEqual(["请到项目页查看。"]);
  });
});

describe("确认回款附一句", () => {
  beforeEach(async () => { await 写能力开关("invoice-by-amount", true); await 写能力开关("finance-proof", true); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); });
  const 造款 = async (登记人 = 销售.id) => (await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: 现在, currency: "CNY", amount: 30, userId: 登记人 } })).id;
  const 确认 = (id: string, 附言?: string, 谁 = 财务) => 以(谁, () => 确认回款(谁, id, 现在, "cash", undefined, 附言));
  const 已确认 = async (id: string) => !!(await prisma.entProjectPayment.findUniqueOrThrow({ where: { id } })).confirmedAt;
  const 记 = async () => JSON.parse((await prisma.auditLog.findFirstOrThrow({ where: { action: "payment-confirm" } })).detail!);

  it("附了一句：操作记录和给负责人的通知都带上，号码打码", async () => {
    const id = await 造款();
    expect(await 确认(id, "  已对上流水，问 13912345678  ")).toMatchObject({ ok: true });
    expect((await 记()).附言).toBe("已对上流水，问 13912345678");
    const 正文 = await 通知正文("财务待办");
    expect(正文).toHaveLength(1);
    expect(正文[0]).toMatch(/^请到项目页查看。 附言：已对上流水，问 /);
    expect(正文[0]).not.toContain("13912345678");
  });

  it("超过 100 字拒且状态不变；没权限先回权限话；没写：照样确认，通知和操作记录照旧", async () => {
    const id = await 造款();
    expect(await 确认(id, "长".repeat(101))).toEqual({ ok: false, error: "附的话最多 100 字" });
    expect(await 确认(id, "长".repeat(101), 销售)).not.toMatchObject({ error: "附的话最多 100 字" });
    expect(await 已确认(id)).toBe(false);
    expect(await 确认(id)).toMatchObject({ ok: true });
    expect(await 记()).not.toHaveProperty("附言");
    expect(await 通知正文("财务待办")).toEqual(["请到项目页查看。"]);
  });

  it("记上了早发过、登记人不是负责人：写了附言才各发一条；后点的附言不落", async () => {
    const 登 = await 造人("s3", "ADMIN", "director");
    const 给 = async (u: 人) => (await prisma.entNotice.findMany({ where: { userId: u.id, kind: "财务待办" } })).map((n) => n.body).sort();
    const 静 = await 造款(登.id);
    expect(await 确认(静)).toMatchObject({ ok: true });
    expect(await 给(登)).toEqual([]);
    const id = await 造款(登.id);
    await prisma.entNotice.create({ data: { userId: 销售.id, kind: "财务待办", title: "旧的记上了", body: "请到项目页查看。", dedupeKey: `payment-recorded:${id}` } });
    expect(await 确认(id, "已对账")).toMatchObject({ ok: true });
    expect(await 给(登)).toEqual(["请到项目页查看。 附言：已对账"]);
    expect((await 给(销售)).filter((b) => b?.includes("附言：已对账"))).toHaveLength(1);
    const 条数 = await prisma.entNotice.count();
    expect(await 确认(id, "晚到的一句")).toMatchObject({ ok: true, 变了: false });
    expect(await prisma.entNotice.count()).toBe(条数);
  });

  it("财务板块关着：没写不发，写了附言才发一条", async () => {
    await 写能力开关("finance-board", false); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
    expect(await 确认(await 造款())).toMatchObject({ ok: true });
    expect(await 通知正文("财务待办")).toEqual([]);
    expect(await 确认(await 造款(), "收到")).toMatchObject({ ok: true });
    expect(await 通知正文("财务待办")).toEqual(["请到项目页查看。 附言：收到"]);
  });
});
