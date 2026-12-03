/**
 * 撤销改负责人：原负责人是无负责人占位账号时放过（同 撤销公海 的 OR 占位邮箱），G22 第 3 件（B）。
 * 撤回后照原样：客户回占位账号、项目回待分配，不补公海行；离职的真人账号照旧拒。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { assignSalesOwner, 撤销改负责人 } from "@/app/(app)/customers/actions";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 总管: 人;
let 甲: 人;

const 造人 = async (email: string, name: string, role: string, bizRole: string | null, active = true): Promise<人> => {
  const u = await prisma.user.create({ data: { email, name, title: "", role, password: "x", active } });
  if (bizRole) await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(bizRole === "sales" ? { line: "内贸" } : {}) } });
  return { id: u.id, name, email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  总管 = await 造人("dir@x", "总管理", "ADMIN", "director");
  甲 = await 造人("jia@x", "销售甲某", "SALES", "sales");
});
afterEach(() => {
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

const 造客户 = async (主人: string) =>
  (await prisma.customer.create({ data: { name: "客户", phone: "", salesOwnerId: 主人, contacts: { create: { name: "联系人", phone: "13900000001", isPrimary: true } } } })).id;

describe("撤销改负责人：原负责人是占位账号", () => {
  it("占位账号名下的客户转给接手人后点撤销：客户回占位账号，项目回待分配（带 awaitAssignAt），不补公海行", async () => {
    const 占位 = await 造人(无负责人占位邮箱, "无负责人", "SALES", null, false);
    const c = await 造客户(占位.id);
    const at = new Date("2026-12-01T01:00:00Z");
    const p = (await prisma.project.create({ data: { name: "项目", customerId: c, ownerId: 占位.id, creatorId: 总管.id, awaitAssignAt: at } })).id;
    const r = await 以(总管, () => assignSalesOwner([c], 甲.id, null, undefined, { 说明: "测试原因" }));
    if (!r.ok) throw new Error(r.error);
    expect(await prisma.project.findUniqueOrThrow({ where: { id: p } })).toMatchObject({ ownerId: 甲.id, awaitAssignAt: null });
    const u = await 以(总管, () => 撤销改负责人(r.原值 ?? [], 甲.id, JSON.parse(JSON.stringify(r.带过来))));
    expect(u).toMatchObject({ ok: true, updated: 1 });
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: c } })).salesOwnerId).toBe(占位.id);
    const 项目 = await prisma.project.findUniqueOrThrow({ where: { id: p } });
    expect(项目.ownerId).toBe(占位.id);
    expect(项目.awaitAssignAt?.toISOString()).toBe(at.toISOString());
    expect(await prisma.customerPool.count({ where: { customerId: c } })).toBe(0);
  });

  it("原负责人是已停用的真人：撤销照旧被拒，提示不变，客户不动", async () => {
    const 离职 = await 造人("gone@x", "离职某", "SALES", "sales");
    const c = await 造客户(离职.id);
    const r = await 以(总管, () => assignSalesOwner([c], 甲.id, null, undefined, { 说明: "测试原因" }));
    if (!r.ok) throw new Error(r.error);
    await prisma.user.update({ where: { id: 离职.id }, data: { active: false } });
    const u = await 以(总管, () => 撤销改负责人(r.原值 ?? [], 甲.id, JSON.parse(JSON.stringify(r.带过来))));
    expect(u).toMatchObject({ ok: false });
    expect((u as { error: string }).error).toContain("的原负责人已停用");
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: c } })).salesOwnerId).toBe(甲.id);
  });
});
