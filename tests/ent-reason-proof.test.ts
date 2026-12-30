/**
 * 凭证退回、作废发票的原因改手填（T-1041 单 5）：开关开着收整句、原文存原处、同一笔登待归纳；关着照旧点选。时刻注入固定值。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日 } from "./helpers/beijing-date";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 记回款, 删回款 } from "@/packs/finance/lib/payment-db";
import { 确认回款, 撤销回款确认, 退回凭证, 传凭证附件, 删凭证附件, 列回款确认, 列凭证附件, 作废发票 } from "@/packs/finance/lib/proof-db";
import { 作废发票Action, 改发票Action, 撤销回款确认Action, 列凭证Action } from "@/packs/finance/ui/projects/id/proof-actions";
import { 作废合同Action } from "@/app/(app)/projects/[id]/contract-actions";
import { assignSalesOwner } from "@/app/(app)/customers/actions";
import { 读原因门槛 } from "@/lib/enterprise/reason-text-db";
import { 能力键前缀 } from "@/lib/capability-store";
import { 交接痕起键 } from "@/lib/enterprise/offboard-creator";
import { 来源登记 } from "@/lib/enterprise/reason-class";
import { 指纹 } from "@/lib/enterprise/ai-judge";
import { 没凭证要选话, 退回要原因话, 已确认不能退回话, 退回的不能删话, 已确认锁住话, 凭证已退回话, 不能退回凭证话 } from "@/lib/project/proof-rules";
import { 彻底删除, 清过期, 恢复, 回收站列表 } from "@/lib/enterprise/soft-delete";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { 清孤儿, 附件文件 } from "@/lib/attachments";
import { 有已确认回款话 } from "@/lib/enterprise/confirmed-payment-guard";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 别的销售: 人, 财务: 人;
let 项目甲 = "", 客户甲 = "";
const T0 = 1_900_000_000_000;
const 某日 = 北京日(new Date(T0));

const 造人 = async (key: string, name: string, role: string, bizRole: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  if (bizRole) await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 文件 = (名 = "回单.png") => ({ name: 名, mime: "image/png", 字节: new Uint8Array([137, 80, 78, 71, 1, 2, 3]) });
const 造款 = async (项目 = 项目甲, 补: Record<string, unknown> = {}) => (await prisma.entProjectPayment.create({ data: { projectId: 项目, paidAt: new Date(T0), currency: "CNY", amount: 100, ...补 } })).id;
const 传 = async (款: string, u: 人 = 销售) => { const r = await 以(u, () => 传凭证附件({ ...u }, { paymentId: 款 }, 文件())); if (!r.ok) throw new Error(r.error); return r.附件.id; };
const 确认 = (款: string, 选?: string, u: 人 = 财务) => 以(u, () => 确认回款({ ...u }, 款, new Date(T0), 选));

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  别的销售 = await 造人("s2", "测试销售乙", "SALES", "sales");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  await 写能力开关("finance-mgmt", true);
  await 写能力开关("finance-proof", true);
  await 写能力开关("invoice-by-amount", true);
  const c = await prisma.customer.create({ data: { name: "编造客户甲", phone: "13900000011", salesOwnerId: 销售.id } });
  客户甲 = c.id;
  项目甲 = (await prisma.project.create({ data: { name: "编造订单甲", customerId: c.id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY" } })).id;
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

const 长句 = "回单上的付款单位和合同对不上，请换一张重传";
const 开填写 = async () => { await 写能力开关("reason-write", true); invalidateSettingsCache(); };
const 类别行 = (source: string, sourceId: string) => prisma.entReasonClass.findUnique({ where: { source_sourceId: { source, sourceId } } });
const 造票 = async () => (await prisma.entProjectInvoice.create({ data: { projectId: 项目甲, amount: 100, currency: "CNY", createdById: 财务.id } })).id;

describe("凭证退回原因手填", () => {
  it("开关开着：字数不够拒、什么都不改；够了原文照存、登一行待归纳、归类按原处读得到", async () => {
    await 开填写();
    const 款 = await 造款();
    const a = await 传(款);
    expect(await 以(财务, () => 列凭证Action({ paymentId: 款 }))).toMatchObject({ ok: true, 原因门槛: await 读原因门槛() });
    expect(await 以(财务, () => 退回凭证({ ...财务 }, a, "看不清"))).toEqual({ ok: false, error: "还差 7 个字" });
    expect((await prisma.attachment.findUniqueOrThrow({ where: { id: a } })).returnedAt).toBeNull();
    expect(await 以(财务, () => 退回凭证({ ...财务 }, a, 长句, new Date(T0)))).toMatchObject({ ok: true });
    expect((await prisma.attachment.findUniqueOrThrow({ where: { id: a } })).returnReason).toBe(长句);
    expect(await 类别行("凭证退回", a)).toMatchObject({ status: "待归纳", hash: 指纹(长句), authorId: 财务.id });
    expect((await 来源登记["凭证退回"]!.读(defaultClient, [a])).get(a)).toEqual({ 原文: 长句, 客户: 客户甲 });
  });

  it("开关关着：照旧只认名单，不登类别行", async () => {
    const a = await 传(await 造款());
    expect(await 以(财务, () => 退回凭证({ ...财务 }, a, "凭证看不清", new Date(T0)))).toMatchObject({ ok: true });
    expect(await 类别行("凭证退回", a)).toBeNull();
  });
});

describe("作废发票原因手填", () => {
  it("开关开着：界面入口字数不够拒；够了原文照存、登待归纳", async () => {
    await 开填写();
    const i = await 造票();
    expect(await 以(财务, () => 作废发票Action(i, "开错了"))).toEqual({ ok: false, error: "还差 7 个字" });
    expect(await 以(财务, () => 作废发票Action(i, 长句))).toEqual({ ok: true });
    expect((await prisma.entProjectInvoice.findUniqueOrThrow({ where: { id: i } })).voidReason).toBe(长句);
    expect(await 类别行("发票作废", i)).toMatchObject({ status: "待归纳", hash: 指纹(长句) });
    expect((await 来源登记["发票作废"]!.读(defaultClient, [i])).get(i)).toEqual({ 原文: 长句, 客户: 客户甲 });
  });

  it("开关开着：对账导入那条路（固定写法）照旧收，不登类别行", async () => {
    await 开填写();
    const i = await 造票();
    expect(await 以(财务, () => 作废发票({ ...财务 }, i, "其他原因：对账", new Date(T0)))).toMatchObject({ ok: true });
    expect(await 类别行("发票作废", i)).toBeNull();
  });
});

const 日志行 = (source: string) => prisma.entReasonClass.findMany({ where: { source } });
/** 原文存在操作日志里的四种：sourceId = 单据 id:操作日志 id */
const 核日志原因 = async (source: "改发票金额" | "撤销回款" | "作废合同" | "转让", 单据: string, action: string) => {
  const 行 = await 日志行(source);
  expect(行).toHaveLength(1);
  const 志 = await prisma.auditLog.findFirstOrThrow({ where: { action }, orderBy: { at: "desc" } });
  expect(行[0]).toMatchObject({ sourceId: `${单据}:${志.id}`, status: "待归纳", hash: 指纹(长句) });
  expect((await 来源登记[source]!.读(defaultClient, [行[0].sourceId])).get(行[0].sourceId)).toEqual({ 原文: 长句, 客户: 客户甲 });
};

describe("改发票金额原因手填", () => {
  const 改 = async (原因: string) => { const i = await 造票(); return { i, r: await 以(财务, () => 改发票Action(i, { amount: 200, currency: "CNY", invoiceDate: 某日, invoiceNo: "TEST-0001", amountReason: 原因, prevAmount: 100, prevCurrency: "CNY" } as never)) }; };
  it("开关开着：字数不够拒、金额不动；够了存进操作记录、登待归纳", async () => {
    await 开填写();
    const 短 = await 改("开错了");
    expect(短.r).toEqual({ ok: false, error: "还差 7 个字" });
    expect((await prisma.entProjectInvoice.findUniqueOrThrow({ where: { id: 短.i } })).amount).toBe(100);
    const 长 = await 改(长句);
    expect(长.r).toMatchObject({ ok: true });
    await 核日志原因("改发票金额", 长.i, "invoice-update");
  });
  it("开关关着：只认名单，不登类别行", async () => {
    expect((await 改(长句)).r).toMatchObject({ ok: false });
    expect((await 改("金额录错了")).r).toMatchObject({ ok: true });
    expect(await 日志行("改发票金额")).toHaveLength(0);
  });
});

describe("撤销回款确认原因手填", () => {
  const 造已确认 = () => 造款(项目甲, { confirmedById: 财务.id, confirmedAt: new Date(T0) });
  it("开关开着：字数不够拒、仍是已确认；够了存进操作记录、登待归纳", async () => {
    await 开填写();
    const 款 = await 造已确认();
    expect(await 以(管, () => 撤销回款确认Action(款, "录错了"))).toEqual({ ok: false, error: "还差 7 个字" });
    expect((await prisma.entProjectPayment.findUniqueOrThrow({ where: { id: 款 } })).confirmedAt).not.toBeNull();
    expect(await 以(管, () => 撤销回款确认Action(款, 长句))).toEqual({ ok: true });
    await 核日志原因("撤销回款", 款, "payment-revoke");
  });
  it("开关关着：短的照收，不登类别行", async () => {
    const 款 = await 造已确认();
    expect(await 以(管, () => 撤销回款确认Action(款, "录错了"))).toEqual({ ok: true });
    expect(await 日志行("撤销回款")).toHaveLength(0);
  });
});

describe("作废合同原因手填", () => {
  const 造合同 = async () => { await 写能力开关("multi-contract", true); return prisma.entProjectContract.create({ data: { projectId: 项目甲, amount: 100, currency: "CNY", createdById: 销售.id } }); };
  const 期 = (c: { amount: number; currency: string; contractNo: string | null; kind: string; status: string }) => ({ amount: c.amount, currency: c.currency, contractNo: c.contractNo, kind: c.kind, status: c.status }) as never;
  it("开关开着：字数不够拒、合同仍生效；够了存进操作记录、登待归纳", async () => {
    await 开填写();
    const c = await 造合同();
    expect(await 以(销售, () => 作废合同Action(c.id, "签错了", 期(c)))).toEqual({ ok: false, error: "还差 7 个字" });
    expect((await prisma.entProjectContract.findUniqueOrThrow({ where: { id: c.id } })).status).toBe("生效");
    expect(await 以(销售, () => 作废合同Action(c.id, 长句, 期(c)))).toEqual({ ok: true });
    await 核日志原因("作废合同", c.id, "contract-void");
  });
  it("开关关着：短的照收，不登类别行", async () => {
    const c = await 造合同();
    expect(await 以(销售, () => 作废合同Action(c.id, "签错了", 期(c)))).toEqual({ ok: true });
    expect(await 日志行("作废合同")).toHaveLength(0);
  });
});

describe("转让原因手填", () => {
  // 客户是内贸线，接手人要同线才转得过去
  beforeEach(async () => { await prisma.entMember.update({ where: { userId: 别的销售.id }, data: { line: "内贸" } }); 忘掉企业版范围(); });
  // 负责人本人转 = 申请移交：不问「直转说明」，只看转让原因
  const 转 = (原因: string | null) => 以(销售, () => assignSalesOwner([客户甲], 别的销售.id, 原因));
  it("开关开着：写了但不够字拒；够了记进操作记录、登待归纳", async () => {
    await 开填写();
    expect(await 转("忙不过来")).toEqual({ ok: false, error: "还差 6 个字" });
    expect(await 转(长句)).toMatchObject({ ok: true });
    await 核日志原因("转让", 客户甲, "assign");
  });
  it("开关开着：不写拒，不登类别行（E-1603 转客户必填）", async () => {
    await 开填写();
    expect(await 转(null)).toMatchObject({ ok: false });
    expect(await 日志行("转让")).toHaveLength(0);
  });
  it("开关关着：只认字典里的项，不登类别行", async () => {
    expect(await 转(长句)).toMatchObject({ ok: false });
    expect(await 转(null)).toMatchObject({ ok: true });
    expect(await 日志行("转让")).toHaveLength(0);
  });
});

describe("交接痕起点补记", () => {
  const 直接开 = async () => { await prisma.setting.create({ data: { key: 能力键前缀 + "reason-write", value: "true" } }); 清能力缓存(); invalidateSettingsCache(); const { 载入能力开关 } = await import("@/lib/capability-store"); await 载入能力开关(); };
  const 起点 = () => prisma.setting.findMany({ where: { key: 交接痕起键 } });
  it("开关直接写库打开：第一次读门槛时补记，两人同时只成一条、之后不改", async () => {
    await 直接开();
    expect(await 起点()).toHaveLength(0);
    await Promise.all([读原因门槛(), 读原因门槛()]);
    const 头 = await 起点();
    expect(头).toHaveLength(1);
    await 读原因门槛();
    expect(await 起点()).toEqual(头);
  });
  it("开关关着：读门槛不记", async () => {
    await 读原因门槛();
    expect(await 起点()).toHaveLength(0);
  });
});
