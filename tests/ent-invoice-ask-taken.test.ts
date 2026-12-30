/** 接手客户后，之前被退回、还没重提的开票申请告诉接手人；撤销转让收掉；开好了不发给停用的申请人（T-1555） */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams(), redirect: (u: string) => { throw new Error(`redirect:${u}`); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 补内贸线 } from "./helpers/seed-line";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { assignSalesOwner, 撤销改负责人 } from "@/app/(app)/customers/actions";
import { 确认交接 } from "@/app/(app)/customers/handover-actions";
import { 审核通过交接 } from "@/app/(app)/customers/handover-review-actions";
import { 转项目通知 } from "@/lib/enterprise/notice-sources";
import { 接手退回开票键头, 收回接手退回开票 } from "@/packs/finance/lib/board/invoice-ask-taken";
import { 通知开好了, 读开票卡 } from "@/packs/finance/lib/board/invoice-ask-db";

const T0 = 1_900_000_000_000;
type 人 = { id: string; name: string; email: string; role: string };
let 管: 人, 甲: 人, 乙: 人, 号 = 0;
const 建 = async (key: string, role: string, bizRole: string, managerId?: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, managerId } });
  return { id: u.id, name: u.name, email: u.email, role };
};
const 当 = (u: 人) => { mocks.user = { ...u }; };
const 刷 = () => { invalidateSettingsCache(); 清能力缓存(); 忘掉企业版范围(); };
const 板块 = async (开: boolean) => { for (const k of ["finance-mgmt", "finance-proof"] as const) await 写能力开关(k, true); await 写能力开关("finance-board", 开); 刷(); await 载入能力开关(); };
/** 一位客户、一个项目、按先后的几张申请 */
const 造 = async (状态们: string[], 意向 = "要票") => {
  const n = ++号;
  const c = await prisma.customer.create({ data: { name: `编造客户${"甲乙丙丁戊己庚"[n - 1]}`, phone: `1380000${String(n).padStart(4, "0")}`, salesOwnerId: 甲.id, followStatus: "待跟进" } });
  const p = await prisma.project.create({ data: { name: `编造项目${"甲乙丙丁戊己庚"[n - 1]}`, customerId: c.id, ownerId: 甲.id, creatorId: 甲.id, phase: "订单", node: "生产备货", amount: 98765, currency: "CNY" } });
  await prisma.entProjectFinance.create({ data: { projectId: p.id, invoiceWish: 意向 } });
  const 单们: string[] = [];
  for (const [i, status] of 状态们.entries()) 单们.push((await prisma.entInvoiceRequest.create({ data: { projectId: p.id, title: "编造抬头", invoiceKind: "普票", amount: 98765, currency: "CNY", byUserId: 甲.id, status, returnReason: status === "已退回" ? "税号不对" : null, createdAt: new Date(T0 + i * 1000) } })).id);
  return { c: c.id, p: p.id, 单们 };
};
const 提醒 = () => prisma.entNotice.findMany({ where: { userId: 乙.id, dedupeKey: { startsWith: 接手退回开票键头 } } });
const 移交确认 = async (ids: string[]) => {
  当(甲); await assignSalesOwner(ids, 乙.id, null, undefined, { 说明: "测试原因" });
  const h = await prisma.entHandover.findFirstOrThrow();
  // 本人发起的先过直属上级审核（T-1752）
  当(管); expect(await 审核通过交接(h.id, h.toUserId)).toMatchObject({ ok: true });
  当(乙); return 确认交接(h.id);
};

beforeEach(async () => {
  await resetDb(); 号 = 0; 刷();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 建("管", "ADMIN", "director");
  甲 = await 建("甲", "SALES", "sales", 管.id);
  乙 = await 建("乙", "SALES", "sales", 管.id);
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  await setSetting("enterprise.rule.handover_confirm", false);
  await 补内贸线();
  await 板块(true);
});
afterEach(() => { vi.unstubAllEnvs(); 刷(); });
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

describe("接手后告诉退回过的开票申请", () => {
  it("确认接手：写明客户、项目和原因，不写金额，点进去到开票申请卡", async () => {
    const x = await 造(["已退回"]);
    expect(await 移交确认([x.c])).toMatchObject({ ok: true });
    const [n, ...多] = await 提醒();
    expect(多).toHaveLength(0);
    expect(n.body).toContain("编造客户甲");
    expect(n.body).toContain("编造项目甲");
    expect(n.body).toContain("税号不对");
    expect(`${n.title}${n.body}`).not.toContain("98765");
    expect(n.link).toContain(`/projects/${x.p}`);
  });

  it("换了负责人：接手人打开开票卡，最近一张就是退回的那张，资料齐，能重提", async () => {
    const x = await 造(["已退回"]);
    expect(await 移交确认([x.c])).toMatchObject({ ok: true });
    const 卡 = await 读开票卡({ id: 乙.id, role: 乙.role }, x.p);
    expect(卡).toMatchObject({ 能提: true });
    expect(卡!.申请们[0]).toMatchObject({ id: x.单们[0], status: "已退回", title: "编造抬头", invoiceKind: "普票", amount: 98765, currency: "CNY" });
  });

  it("单独把项目转给别人：也告诉", async () => {
    const x = await 造(["已退回"]);
    await prisma.project.update({ where: { id: x.p }, data: { ownerId: 乙.id } });
    await 转项目通知({ id: 管.id, name: 管.name }, x.p);
    expect(await 提醒()).toHaveLength(1);
  });

  it("重提过、撤回了、不要票了的不提醒；财务板块没开不发", async () => {
    const 们 = [await 造(["已退回", "待开"]), await 造(["已退回", "已撤回"]), await 造(["已退回"], "不要票"), await 造(["待开", "已退回"])];
    expect(await 移交确认(们.map((x) => x.c))).toMatchObject({ ok: true, 客户: 4 });
    expect(await 提醒()).toHaveLength(0);
    await 板块(false);
    const y = await 造(["已退回"]);
    当(管); expect(await assignSalesOwner([y.c], 乙.id, null, undefined, { 说明: "测试原因" })).toMatchObject({ ok: true });
    expect(await 提醒()).toHaveLength(0);
  });

  it("上级直接转 6 位：合成一条，列 5 个；撤销转让，没读就收掉", async () => {
    const 们 = []; for (let i = 0; i < 6; i++) 们.push(await 造(["已退回"]));
    当(管);
    const r = await assignSalesOwner(们.map((x) => x.c), 乙.id, null, undefined, { 说明: "测试原因" });
    if (!r.ok) throw new Error(r.error);
    const n = await 提醒();
    expect(n).toHaveLength(1);
    expect(n[0].body).toContain("另有 1 个项目");
    expect(await 撤销改负责人(们.map((x) => ({ id: x.c, 值: 甲.id })), 乙.id, r.带过来)).toMatchObject({ ok: true, updated: 6 });
    expect(await 提醒()).toHaveLength(0);
  });

  it("撤了一部分：没读的换成只说剩下的；一个不剩时没读的删、读过的不动", async () => {
    const x = await 造(["已退回"]), y = await 造(["已退回"]);
    expect(await 移交确认([x.c, y.c])).toMatchObject({ ok: true });
    const 还 = (id: string) => prisma.project.update({ where: { id }, data: { ownerId: 甲.id } });
    expect((await 提醒())[0].title).toContain("2 个项目");
    // 撤掉链接指着的那一个
    const 先 = (await 提醒())[0].link!.includes(x.p) ? { 撤: x.p, 撤名: "编造项目甲", 留: y.p, 留名: "编造项目乙" } : { 撤: y.p, 撤名: "编造项目乙", 留: x.p, 留名: "编造项目甲" };
    await 还(先.撤); await 收回接手退回开票(乙.id);
    const 剩 = await 提醒();
    expect(剩).toHaveLength(1);
    expect(剩[0].title).toContain("有一张开票申请");
    expect(剩[0].body).toContain(先.留名);
    expect(剩[0].body).not.toContain(先.撤名);
    expect(剩[0].link).toContain(`/projects/${先.留}`);
    await 还(先.留);
    await prisma.entNotice.updateMany({ where: { userId: 乙.id }, data: { readAt: new Date(T0) } });
    await 收回接手退回开票(乙.id);
    expect(await 提醒()).toHaveLength(1);
    await prisma.entNotice.updateMany({ where: { userId: 乙.id }, data: { readAt: null } });
    await 收回接手退回开票(乙.id);
    expect(await 提醒()).toHaveLength(0);
  });
});

it("发票开好了：申请人停用了就只发现负责人", async () => {
  const x = await 造(["待开"]);
  await prisma.project.update({ where: { id: x.p }, data: { ownerId: 乙.id } });
  await prisma.user.update({ where: { id: 甲.id }, data: { active: false } });
  await 通知开好了(x.单们[0]);
  expect((await prisma.entNotice.findMany({ where: { dedupeKey: { startsWith: "invoice-ask-done:" } } })).map((n) => n.userId)).toEqual([乙.id]);
});
