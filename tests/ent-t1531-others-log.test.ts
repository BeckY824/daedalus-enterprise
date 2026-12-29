/** 普通员工读不到别人的操作日志（T-1531）：几处拿日志判断 / 显示别人动作的，按看的人的身份跑也要对。数据都是编的 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { ReactElement } from "react";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 回收站副手键 } from "@/lib/enterprise/org";
import { 无负责人占位Id } from "@/lib/no-owner-db";
import { 超上限标记 } from "@/lib/enterprise/market-transfer";
import { 默认组织规则 } from "@/lib/project/org-rules";
import { 读发货进度 } from "@/lib/project/finance-board/ship-steps";
import { 公海页主体 } from "@/app/(app)/pool/pool-body";
import { 恢复有效客户, 标无效客户 } from "@/app/(app)/pool/actions";
import { 读公司自定日, 存公司自定日 } from "@/app/(app)/settings/holiday-actions";
import { 恢复过要计数 } from "@/lib/enterprise/restore-count";
import { 记启用时间 } from "@/lib/project/finance-board/settings";
import { 两道拦老单 } from "@/lib/project/finance-board/order-age-db";
import { 北京日, 北京时刻 } from "./helpers/beijing-date";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const T0 = 1_900_000_000_000, 天 = 86_400_000;
/** 第 n 天的北京 10:46；第 0 天是周一 */
const 第 = (n: number) => new Date(T0 + n * 天 + 9 * 3_600_000);
let 总管: 人, 销管: 人, 销售: 人, 别的销售: 人;

const 造人 = async (key: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `编造${key}`, title: "", role: bizRole === "director" ? "ADMIN" : "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line: bizRole === "sales" ? "内贸" : null } });
  return { id: u.id, name: u.name, email: u.email, role: u.role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 记 = (u: 人, data: { action: string; entity: string; entityId: string; summary: string; detail?: string; at?: Date }) =>
  prisma.auditLog.create({ data: { userId: u.id, userName: u.name, ...data } });

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  总管 = await 造人("总管", "director"); 销管 = await 造人("销管", "sales_mgr");
  销售 = await 造人("销售甲", "sales"); 别的销售 = await 造人("销售乙", "sales");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(回收站副手键, [销管.id]);
  for (const k of ["finance-mgmt", "finance-board", "reason-write"] as const) await 写能力开关(k, true);
  invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); 忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });

describe("项目页发货进度：别人退回重新备货", () => {
  const 造 = async () => {
    const c = await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } });
    const p = await prisma.project.create({ data: { name: "编造订单一", customerId: c.id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货" } });
    await prisma.entShipment.create({ data: { projectId: p.id, seq: 1, status: "待备货", createdAt: 第(0), requestedAt: 第(0) } });
    await 记(总管, { action: "shipment", entity: "Project", entityId: p.id, summary: "改了发货的货，退回重新备货", at: 第(3) });
    return p.id;
  };
  it("销售看到的天数从退回那刻起算，日志原文不带出来", async () => {
    const id = await 造();
    const r = await 以(销售, () => 读发货进度(销售, id, 第(4)));
    expect(r).toMatchObject({ 当前: 0, 话: "等生产 · 1 天" });
    expect(JSON.stringify(r)).not.toContain("退回重新备货");
  });
  it("看不到这个项目的销售照旧什么都拿不到", async () => {
    const id = await 造();
    expect(await 以(别的销售, () => 读发货进度(别的销售, id, 第(4)))).toBeNull();
  });
});

describe("公海分配选人：别人转入造成的超上限", () => {
  it("销售管理悬停看得到最近一次因哪次转入，明细里的客户编号不带出来", async () => {
    await setSetting("orgRules", { ...默认组织规则, 公海: { ...默认组织规则.公海, 持有上限开: true, 默认上限: 1 } });
    invalidateSettingsCache();
    const c = await prisma.customer.create({ data: { name: "编造客户二", phone: "13800000002", salesOwnerId: 销售.id } });
    for (const n of ["一", "二"]) await prisma.project.create({ data: { name: `编造项目${n}`, customerId: c.id, ownerId: 销售.id, creatorId: 销售.id } });
    const 句 = "这次转入 1 个项目，多超 1 个（转入后持有 2 / 上限 1）";
    await 记(总管, { action: "over-cap", entity: 超上限标记, entityId: 销售.id, summary: 句, detail: JSON.stringify({ customerId: "编造明细号" }) });
    const 页 = await 以(销管, () => 公海页主体(销管 as never, {})) as ReactElement<Record<string, unknown>>;
    const 文 = JSON.stringify(页.props);
    expect(文).toContain(句);
    expect(文).not.toContain("编造明细号");
  });
});

describe("放假日卡：系统管理员改过", () => {
  it("销售看得到谁改的、改了什么，仍然不能改，前后整份不带出来", async () => {
    const 日 = 北京日(第(0));
    expect(await 以(总管, () => 存公司自定日([{ 日, 类型: "放假", 说明: "编造团建" }]))).toEqual({ ok: true, 变了: true });
    const r = await 以(销售, 读公司自定日);
    expect(r).toMatchObject({ ok: true, 能改: false, 最近: [{ 谁: 总管.name, 话: expect.stringContaining("编造团建") }] });
    if (r.ok) expect(Object.keys(r.最近[0]).sort()).toEqual(["时间", "话", "谁"].sort());
  });
});

describe("公海恢复后撤销（原因要手写）", () => {
  const 早 = 北京时刻("2000-01-03 10:00");
  const 造 = async () => {
    const c = await prisma.customer.create({ data: { name: "编造客户三", phone: "13800000003", salesOwnerId: await 无负责人占位Id(prisma), poolInvalidAt: 早 } });
    await prisma.customerPool.create({ data: { customerId: c.id, reason: "手动" } });
    await 记(总管, { action: "pool-invalid", entity: "Customer", entityId: c.id, summary: "标成无效", detail: JSON.stringify({ 原因: "编造的原因一句" }), at: 早 });
    expect(await 以(销管, () => 恢复有效客户([c.id]))).toMatchObject({ ok: true, updated: 1 });
    return c.id;
  };
  it("刚恢复就撤：不问原因，沿用别人当初写的那句", async () => {
    const id = await 造();
    expect(await 以(销管, () => 标无效客户([id]))).toMatchObject({ ok: true, updated: 1 });
    const 行 = await prisma.auditLog.findFirstOrThrow({ where: { userId: 销管.id, action: "pool-invalid", entityId: id } });
    expect(JSON.parse(行.detail!)).toMatchObject({ 原因: "编造的原因一句" });
  });
  it("我恢复后别人又标过、又恢复过：不算我刚恢复的，照样要原因", async () => {
    const id = await 造();
    const 后 = (await prisma.auditLog.findFirstOrThrow({ where: { userId: 销管.id, action: "pool-restore", entityId: id } })).at.getTime();
    await 记(总管, { action: "pool-invalid", entity: "Customer", entityId: id, summary: "标成无效", at: new Date(后 + 1000) });
    await 记(总管, { action: "pool-restore", entity: "Customer", entityId: id, summary: "恢复成有效", at: new Date(后 + 2000) });
    expect(await 以(销管, () => 标无效客户([id]))).toMatchObject({ ok: false });
    expect((await prisma.customer.findUniqueOrThrow({ where: { id } })).poolInvalidAt).toBeNull();
  });
});

describe("查重领取前预先查满额：系统管理员恢复过的客户", () => {
  const 造 = async (恢复: { entityId?: string; 批量?: boolean; at: Date }) => {
    const c = await prisma.customer.create({ data: { name: "编造客户四", phone: "13800000004", salesOwnerId: await 无负责人占位Id(prisma) } });
    await prisma.customerPool.create({ data: { customerId: c.id, reason: "手动", at: 第(1) } });
    await prisma.auditLog.create({ data: { userId: 总管.id, userName: 总管.name, action: "pool-restore", entity: "Customer", entityId: 恢复.批量 ? null : c.id, summary: "恢复成有效", detail: 恢复.批量 ? JSON.stringify({ ids: [c.id] }) : null, at: 恢复.at } });
    return c.id;
  };
  it.each([["单条", false], ["批量", true]])("%s恢复：市场成员、销售、系统管理员数出来都一样，要计数", async (_, 批量) => {
    const 市场 = await 造人("市场甲", "market");
    const id = await 造({ 批量, at: 第(2) });
    for (const u of [市场, 销售, 总管]) expect([u.name, await 以(u, () => 恢复过要计数(prisma, id))]).toEqual([u.name, true]);
  });
  it("这次进公海之前恢复的照旧不算", async () => {
    const id = await 造({ at: 第(0) });
    expect(await 以(销售, () => 恢复过要计数(prisma, id))).toBe(false);
  });
});

describe("新老单：板块打开后别人补填的早签约日期", () => {
  const 造 = async (改的那天: number) => {
    await 记启用时间(第(0));
    invalidateSettingsCache();
    const c = await prisma.customer.create({ data: { name: "编造客户五", phone: "13800000005", salesOwnerId: 销售.id } });
    const p = await prisma.project.create({ data: { name: "编造订单五", customerId: c.id, ownerId: 销售.id, creatorId: 销售.id, phase: "商机", createdAt: 第(-40), signDate: 第(-30) } });
    await 记(总管, { action: "update", entity: "Project", entityId: p.id, summary: `项目「编造订单五」签约日期：没填 → ${北京日(第(-30))}`, at: 第(改的那天) });
    return p.id;
  };
  it("打开后才填的不算老单，销售和系统管理员看到的一样", async () => {
    const id = await 造(3);
    for (const u of [销售, 总管]) expect([u.name, await 以(u, () => 两道拦老单(id, prisma))]).toEqual([u.name, false]);
  });
  it("打开前就填好的照旧算老单", async () => {
    const id = await 造(-20);
    for (const u of [销售, 总管]) expect([u.name, await 以(u, () => 两道拦老单(id, prisma))]).toEqual([u.name, true]);
  });
});
