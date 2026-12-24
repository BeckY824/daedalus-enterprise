/**
 * 财务板块底座（T-1056）：迁移可重复跑且和表结构一致、总开关、写入放行、指定人名单、岗位读发货单、项目 / 客户合并、随删。
 * 测试数据都是编的；时间用注入的固定毫秒数。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键, 读组织 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务, 在财务名单 } from "@/lib/enterprise/permissions";
import { 指定人键 } from "@/lib/enterprise/finance-people-core";
import { 存指定人, 能办, 读指定人原文, 指定人们 } from "@/lib/enterprise/finance-people";
import { 财务板块开着 } from "@/lib/project/finance-board/switch";
import { 按身份写, 不能办话 } from "@/lib/project/finance-board/write";
import { 财务板块写 } from "@/lib/team-scope";
import { 岗位发货单们 } from "@/lib/project/finance-board/shipment-read";
import { 启用时间, 记启用时间, 两道拦怎么拦, 设两道拦 } from "@/lib/project/finance-board/settings";
import { 变更走向, 发货走向, 能走 } from "@/lib/project/finance-board/states";
import { 是无凭证原因 } from "@/lib/project/proof-rules";
import { 阶段和钱拦, 钱 } from "@/lib/enterprise/project-merge";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 财务: 人, 只读: 人, 生产: 人, 项目id = "", 客户id = "";
const T0 = 1_900_000_000_000;
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 开 = async (财务管理: boolean, 板块: boolean | undefined) => { await 写能力开关("finance-mgmt", 财务管理); await 写能力开关("finance-board", 板块); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); }; // 载一遍：同服务启动（instrumentation）
const 申请 = () => prisma.entInvoiceRequest.create({ data: { projectId: 项目id, title: "编造抬头", invoiceKind: "专票", amount: 100, currency: "CNY", byUserId: 销售.id } });

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "ADMIN", "director"); 销售 = await 造人("s1", "SALES", "sales");
  财务 = await 造人("fin", "SALES", "admin"); 只读 = await 造人("ro", "SALES", "admin"); 生产 = await 造人("mfg", "SALES", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务.id]);
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造订单一", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "线索", node: "潜客培育" } })).id;
  忘掉企业版范围();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("迁移", () => {
  it("老库上连跑两遍：老行不动，表列和 schema 建出来的一样", async () => {
    const 迁 = readdirSync("migrations").filter((f) => /^20261224.*\.sql$/.test(f)).sort().map((f) => readFileSync(`migrations/${f}`, "utf8"));
    const 新表 = [...new Set(迁.flatMap((s) => [...s.matchAll(/CREATE TABLE IF NOT EXISTS "(\w+)"/g)].map((m) => m[1])))];
    expect(新表.length).toBe(12);
    const db = new DatabaseSync(":memory:");
    db.exec('CREATE TABLE "Project"("id" TEXT PRIMARY KEY); CREATE TABLE "Customer"("id" TEXT PRIMARY KEY);');
    for (const t of ["Attachment", "EntProjectInvoice", "EntProjectPayment"]) db.exec(`CREATE TABLE "${t}"("id" TEXT PRIMARY KEY); INSERT INTO "${t}" VALUES ('老');`);
    for (const 遍 of [1, 2]) for (const s of 迁) { try { db.exec(s); } catch (e) { if (遍 === 1 || !/duplicate column name/.test(String(e))) throw e; } }
    const 列of = (xs: { name: string; type: string; notnull: unknown; dflt_value: unknown }[]) => xs.map((c) => `${c.name}|${c.type}|${Number(c.notnull)}|${c.dflt_value}`).sort();
    for (const t of 新表) {
      const 库 = await prisma.$queryRawUnsafe<{ name: string; type: string; notnull: unknown; dflt_value: unknown }[]>(`PRAGMA table_info("${t}")`);
      expect(列of(db.prepare(`PRAGMA table_info("${t}")`).all() as never), t).toEqual(列of(库));
    }
    db.exec(`INSERT INTO "Project" VALUES ('p')`);
    const 变更 = (id: string, st: string) => db.exec(`INSERT INTO "EntContractChange"("id","projectId","contractId","kind","status","reason","byUserId","updatedAt") VALUES ('${id}','p','k','改金额','${st}','编造','u',0)`);
    变更("1", "已拒绝"); 变更("2", "待审"); expect(() => 变更("3", "待审")).toThrow(/UNIQUE/);
    const 发货 = (seq: number, st: string) => db.exec(`INSERT INTO "EntShipment"("id","projectId","seq","status","updatedAt") VALUES ('s${seq}','p',${seq},'${st}',0)`);
    发货(1, "已取消"); 发货(2, "待放行"); expect(() => 发货(3, "待备货")).toThrow(/UNIQUE/);
    expect(db.prepare('SELECT * FROM "EntProjectPayment"').all()).toEqual([{ id: "老", receiptNo: null, payerName: null, backfill: 0, part: null, splitFromId: null }]);
    expect(db.prepare('SELECT * FROM "Attachment"').all()).toEqual([{ id: "老", contractId: null, contractVersion: null, contractChangeId: null, priceLogId: null, settleId: null, settleReceiptId: null }]);
  });
});

describe("平台批次", () => {
  it("同一单两边同时加只成一个；批次作废同一笔放开，能再进别的批次", async () => {
    const 批 = () => prisma.entPlatformSettle.create({ data: { platform: "编造平台", currency: "CNY" } });
    const [甲, 乙] = [await 批(), await 批()];
    const 加单 = (settleId: string) => prisma.entPlatformSettleItem.create({ data: { settleId, projectId: 项目id } });
    const 两次 = await Promise.allSettled([加单(甲.id), 加单(乙.id)]);
    expect(两次.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    const [成] = await prisma.entPlatformSettleItem.findMany();
    await prisma.entPlatformSettle.updateMany({ where: { id: 成.settleId, status: "待核" }, data: { status: "已作废", voidedAt: new Date(T0) } });
    expect((await prisma.entPlatformSettleItem.findUniqueOrThrow({ where: { id: 成.id } })).voidedAt?.getTime()).toBe(T0);
    await 加单(成.settleId === 甲.id ? 乙.id : 甲.id);
    expect(await prisma.entPlatformSettleItem.count()).toBe(2);
  });
});

describe("总开关", () => {
  it("没设 = 关；要财务管理也开着；关着时名单、平台已查账、两道拦都是老样子", async () => {
    expect(财务板块开着()).toBe(false);
    await 开(false, true); expect(财务板块开着()).toBe(false);
    await setSetting(指定人键, { 财务: [只读.id], 生产: [生产.id] }); await 设两道拦("首款到账", "提醒"); await 设两道拦("交付结清", "提醒");
    await 开(true, undefined);
    const org = await 读组织();
    expect(指定人们("生产", org)).toEqual([]);
    expect([在财务名单(财务.id, org), 在财务名单(只读.id, org), 能办("财务", 财务, org), 能办("生产", 生产, org)]).toEqual([true, false, false, false]);
    expect([await 两道拦怎么拦("首款到账"), await 两道拦怎么拦("交付结清")]).toEqual(["照旧拦", "照旧拦"]);
    expect([是无凭证原因("platform"), 是无凭证原因("platform", true), 是无凭证原因("cash")]).toEqual([false, true, true]);
  });
  it("启用时间只记第一次；两道拦默认照旧拦、可切成提醒", async () => {
    await 开(true, true);
    expect(await 启用时间()).toBeNull();
    await 记启用时间(new Date(T0)); await 记启用时间(new Date(T0 + 1000)); invalidateSettingsCache();
    expect((await 启用时间())?.getTime()).toBe(T0);
    const 两 = async () => [await 两道拦怎么拦("首款到账"), await 两道拦怎么拦("交付结清")];
    expect(await 两()).toEqual(["照旧拦", "照旧拦"]);
    await 设两道拦("首款到账", "提醒"); expect(await 两()).toEqual(["提醒", "照旧拦"]);
    await 设两道拦("首款到账", "照旧拦"); await 设两道拦("交付结清", "提醒"); expect(await 两()).toEqual(["照旧拦", "提醒"]);
  });
});

describe("名单和写入放行", () => {
  it("财务没设过 = 写死的两位；存过按存的；至少留一位；只有系统管理员能改", async () => {
    await prisma.user.update({ where: { id: 只读.id }, data: { title: "财务" } }); // 财务名单只收财务身份的人
    await 开(true, true);
    let org = await 读组织();
    expect((await 读指定人原文()).财务).toEqual([...开票列表财务]);
    expect(在财务名单(财务.id, org)).toBe(true);
    expect((await 存指定人(财务, org, "生产", [生产.id])).ok).toBe(false);
    expect((await 存指定人(管, org, "财务", [])).ok).toBe(false);
    expect(await 存指定人(管, org, "生产", [生产.id])).toEqual({ ok: true });
    expect(await 存指定人(管, org, "财务", [只读.id])).toEqual({ ok: true });
    invalidateSettingsCache(); org = await 读组织();
    expect([在财务名单(财务.id, org), 在财务名单(只读.id, org)]).toEqual([false, true]);
    expect(指定人们("生产", org)).toEqual([生产.id]);
  });
  it("开关缓存还没跟上时读出来的组织表，开关跟上后名单照样认；关了马上不认", async () => {
    await prisma.user.update({ where: { id: 只读.id }, data: { title: "财务" } }); // 名单里的人要仍是财务身份才算
    await 开(true, true); await setSetting(指定人键, { 财务: [只读.id], 生产: [生产.id] }); invalidateSettingsCache();
    清能力缓存(); const org = await 读组织(); await 载入能力开关();
    expect([能办("生产", 生产, org), 在财务名单(只读.id, org), 在财务名单(财务.id, org)]).toEqual([true, true, false]);
    await 写能力开关("finance-board", false);
    expect([能办("生产", 生产, org), 在财务名单(只读.id, org), 在财务名单(财务.id, org), 指定人们("生产", org)]).toEqual([false, false, true, []]);
  });
  it("财务（只读管理员）按身份写得进新表，直接写照拦；别的只读管理员包不进去；包着写别的表照拦", async () => {
    await 开(true, true);
    const org = await 读组织();
    await expect(以(财务, () => 申请())).rejects.toThrow();
    await 以(财务, () => 按身份写("财务", 财务, org, () => 申请()));
    expect(await prisma.entInvoiceRequest.count()).toBe(1);
    await expect(以(只读, () => 按身份写("财务", 只读, org, () => 申请()))).rejects.toThrow(不能办话);
    await expect(以(只读, () => 申请())).rejects.toThrow();
    await expect(以(财务, () => 财务板块写(() => prisma.project.update({ where: { id: 项目id }, data: { name: "改了" } })))).rejects.toThrow();
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 项目id } })).name).toBe("编造订单一");
  });
});

describe("跟着项目、客户走", () => {
  it("岗位读发货单：没有金额、欠款、放行结论和原因；不在名单回空；不同意显示成待放行", async () => {
    await 开(true, true); await setSetting(指定人键, { 生产: [生产.id] }); invalidateSettingsCache();
    const org = await 读组织();
    await prisma.entShipment.create({ data: { projectId: 项目id, status: "不同意", content: "编造货 2 台", verdict: "不同意", verdictReason: "机密原因", owedAmount: 7777, owedCurrency: "CNY", promisedPayAt: new Date(T0) } });
    const 行 = await 以(生产, () => 岗位发货单们("生产", 生产, org));
    expect(行).toHaveLength(1);
    expect(行[0]).toMatchObject({ status: "待放行", 项目: "编造订单一", 客户: "编造客户一" });
    expect(JSON.stringify(行)).not.toMatch(/7777|机密|verdict|owed|promised/);
    expect(await 以(只读, () => 岗位发货单们("生产", 只读, org))).toEqual([]);
  });
  it("有财务记录的项目不能合并；没有的照旧不拦", async () => {
    const p = { name: "编造订单一", phase: "线索" };
    expect(阶段和钱拦(p, "并掉", await 钱(prisma, 项目id))).toEqual([]);
    await 申请();
    expect(阶段和钱拦(p, "并掉", await 钱(prisma, 项目id)).join()).toContain("有财务记录");
  });
  it("项目真删，挂着的行一起删；回款删了冲抵跟着删", async () => {
    const 笔 = await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: new Date(T0), currency: "CNY", amount: 5 } });
    const 段 = await prisma.entPaymentStage.create({ data: { projectId: 项目id, name: "首款", amount: 5, currency: "CNY" } });
    await prisma.entPaymentAlloc.create({ data: { projectId: 项目id, paymentId: 笔.id, stageId: 段.id, amount: 5 } });
    await prisma.entProjectPayment.delete({ where: { id: 笔.id } });
    expect(await prisma.entPaymentAlloc.count()).toBe(0);
    await 申请(); await prisma.project.delete({ where: { id: 项目id } });
    expect([await prisma.entPaymentStage.count(), await prisma.entInvoiceRequest.count()]).toEqual([0, 0]);
  });
  it("状态只许走登记过的", () => {
    expect([能走(变更走向, "待审", "已生效"), 能走(变更走向, "已同意", "待重审"), 能走(发货走向, "待备货", "已放行"), 能走(发货走向, "不同意", "待放行"), 能走(发货走向, "乱写", "待放行")]).toEqual([false, true, false, true, false]);
  });
});
