/**
 * P-教练-26 真入口（1212A-12 审后修第 4 条）：兼教练的销售在「自己已加入项目组」的客户下，走客户页真入口 给客户建项目 能建、按钮也摆；
 * 待批申请 / 纯教练 / 别的客户 / 退组后都不行。只放建项目这一件：改客户、联系人、待办、沟通照拦（数据层用例见 ent-coach-role-write-block）。
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma, defaultClient } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 给客户建项目, 建项目带走的项目 } from "@/app/(app)/customers/[id]/project-actions";
import { 教练可建项目 } from "@/lib/team-scope";
import { 北京日期 } from "./helpers/beijing-date";

let 兼: string, 纯: string, 同事: string;
let 进组客: string, 待批客: string, 别客: string;
let 序 = 0;
const 当 = (id: string) => { mocks.user = { ...mocks.user, id }; };
const 客 = async (owner: string) => (await prisma.customer.create({ data: { name: `客户${++序}`, phone: `1381111${String(序).padStart(4, "0")}`, salesOwnerId: owner } })).id;
const 项 = async (customerId: string, owner: string) => (await prisma.project.create({ data: { name: `项目${++序}`, customerId, ownerId: owner, creatorId: owner, phase: "商机", node: "明确需求" } })).id;
const 建 = (我: string, customerId: string) => 以谁的身份(我, () => 给客户建项目({
  customerId,
  项目: { name: `新项目${++序}`, amount: 0, currency: "CNY", ownerId: 我, 业务线: "内贸" },
  跟进: { type: "PHONE", content: "聊了需求", occurredAt: `${北京日期()} 10:00`, 节点: "潜客培育", 明确回复: false },
}));
const 重算 = () => { invalidateSettingsCache(); 忘掉企业版范围(); };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const 号 = async (id: string, bizRole: string) => {
    await prisma.user.create({ data: { id, email: `${id}@x.com`, name: id, title: "", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: id, bizRole } });
  };
  兼 = "cp_both"; 纯 = "cp_pure"; 同事 = "cp_peer";
  await 号(兼, "sales,coach"); await 号(纯, "coach"); await 号(同事, "sales");
  await setSetting(规则.按组织看客户.key, true);
  进组客 = await 客(同事); 待批客 = await 客(同事); 别客 = await 客(同事);
  const p1 = await 项(进组客, 同事); const p2 = await 项(待批客, 同事); await 项(别客, 同事);
  await prisma.projectMember.create({ data: { projectId: p1, userId: 兼, inviteStatus: "JOINED" } });
  await prisma.projectMember.create({ data: { projectId: p1, userId: 纯, inviteStatus: "JOINED" } });
  await prisma.projectMember.create({ data: { projectId: p2, userId: 兼, inviteStatus: "INVITED" } });
  重算();
});

describe("兼教练在已入组客户下建项目：真入口 给客户建项目", () => {
  it("已入组：能建，负责人默认本人，按钮判定也放行；待办 / 联系人仍拦", async () => {
    当(兼);
    const r = await 建(兼, 进组客);
    expect(r.ok, JSON.stringify(r)).toBe(true);
    if (!r.ok) return;
    expect((await prisma.project.findUniqueOrThrow({ where: { id: r.projectId } })).ownerId).toBe(兼);
    expect(await prisma.followUpProject.count({ where: { projectId: r.projectId } })).toBe(1); // 建项目带出的首条沟通一并落
    expect(await 以谁的身份(兼, () => 教练可建项目(defaultClient, 进组客))).toBe(true);
    const 拦 = async (f: () => Promise<unknown>) => { try { await f(); return "放行"; } catch (e) { return (e as { code?: string }).code === "CRM_READONLY" ? "拦" : "别的错"; } };
    expect(await 以谁的身份(兼, () => 拦(() => prisma.task.create({ data: { title: "x", customerId: 进组客, ownerId: 兼 } })))).toBe("拦");
    expect(await 以谁的身份(兼, () => 拦(() => prisma.contact.create({ data: { name: "x", customerId: 进组客 } })))).toBe("拦");
  });
  it("只有待批申请：不能建、按钮判定不放行", async () => {
    当(兼);
    expect(await 建(兼, 待批客)).toMatchObject({ ok: false });
    expect(await 以谁的身份(兼, () => 教练可建项目(defaultClient, 待批客))).toBe(false);
    expect(await prisma.project.count({ where: { customerId: 待批客 } })).toBe(1);
  });
  it("别的客户（没进组）：不能建", async () => {
    当(兼);
    expect(await 建(兼, 别客)).toMatchObject({ ok: false });
    expect(await 以谁的身份(兼, () => 教练可建项目(defaultClient, 别客))).toBe(false);
  });
  it("纯教练（不兼销售）即使在组里：不能建", async () => {
    当(纯);
    expect(await 建(纯, 进组客)).toMatchObject({ ok: false });
    expect(await 以谁的身份(纯, () => 教练可建项目(defaultClient, 进组客))).toBe(false);
  });
  it("退组后（成员行删掉）：不能建", async () => {
    当(兼);
    await prisma.projectMember.deleteMany({ where: { userId: 兼 } });
    重算();
    expect(await 建(兼, 进组客)).toMatchObject({ ok: false });
    expect(await 以谁的身份(兼, () => 教练可建项目(defaultClient, 进组客))).toBe(false);
  });
  it("带走预览入口（建项目带走的项目）对已入组客户不再被「同事的客户」提前打回：不抛错、回 0 个", async () => {
    当(兼);
    expect(await 以谁的身份(兼, () => 建项目带走的项目(进组客, { ownerId: 兼, 分配方式: 0 }))).toEqual({ 项目数: 0, 项目: [] });
  });
});
