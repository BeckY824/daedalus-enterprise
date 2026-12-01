/**
 * E-666 七：无效客户恢复后分配，恢复也是分配——计入接手人本月已分、按均衡规则一条一条累加，批量恢复的不能全给同一个人。
 * 对照：没恢复过的公海分配照旧不计数（11-18 第 2 题）。
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "市场", email: "a@x", role: "SALES", title: "", avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));

import { prisma } from "@/lib/prisma";
import { setSetting } from "@/lib/settings";
import { resetDb } from "./reset";
import { 批量自动分配, 设线部门 } from "@/app/(app)/leads/assign-actions";
import { 本月已分, 不设配额key } from "@/lib/enterprise/lead-assign";
import { 规则 } from "@/lib/enterprise/rules";

const 当 = (id: string, name: string) => { mocks.user = { ...mocks.user, id, name }; };

let 老板: string, 市场: string, 外一: string, 外二: string, 外三: string;
let 客户号 = 0;

const 建项目 = async (name: string, extra: { pooledAt?: Date; ownerId?: string; 放的人?: string } = {}) => {
  const 客户 = (await prisma.customer.create({ data: { name: `客户${++客户号}`, phone: `1390000${String(客户号).padStart(4, "0")}`, salesOwnerId: 市场, addrCountry: "美国" } })).id;
  const id = (await prisma.project.create({ data: { name, customerId: 客户, ownerId: extra.ownerId ?? 市场, creatorId: 市场, bizLine: "外贸", ...(extra.pooledAt ? { pooledAt: extra.pooledAt } : {}) } })).id;
  // 放回公海的留痕：历史负责人 = 最近一次 pool-release 的 fromOwnerId（企业版进公海清了负责人）
  if (extra.放的人) {
    await prisma.projectNodeLog.create({ data: { projectId: id, userId: extra.放的人, toPhase: "线索", toNode: "潜客培育", kind: "pool-release", fromOwnerId: extra.放的人 } });
  }
  return id;
};
const _公海项目 = (name: string, 放的人: string) => 建项目(name, { pooledAt: new Date(), ownerId: "", 放的人 });
const 项目 = (id: string) => prisma.project.findUniqueOrThrow({ where: { id } });

beforeEach(async () => {
  await resetDb();
  const 部 = async (name: string, parentId: string | null = null) => (await prisma.entDept.create({ data: { name, parentId } })).id;
  const 外贸部 = await 部("外贸事业部");
  const MVP = await 部("MVP战队", 外贸部);
  const 雄鹰 = await 部("雄鹰战队", 外贸部);
  let 第几 = 0;
  const 人 = async (email: string, name: string, bizRole: string, deptId: string | null, line: string | null = null) => {
    第几++;
    const id = (await prisma.user.create({ data: { email, name, title: "", role: "SALES", password: "x", active: true, createdAt: new Date(2026, 0, 第几) } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole, deptId, line } });
    return id;
  };
  老板 = await 人("boss", "老板", "director", null);
  市场 = await 人("mkt", "市场", "marketing_mgr", null);
  外一 = await 人("w1", "外贸销售一", "sales", MVP, "外贸");
  外二 = await 人("w2", "外贸销售二", "sales", 雄鹰, "外贸");
  外三 = await 人("w3", "外贸销售三", "sales", MVP, "外贸");
  for (const k of [规则.按组织看客户.key, 规则.线索分配.key]) await setSetting(k, true);
  await setSetting(不设配额key, true);
  当(老板, "老板");
  expect(await 设线部门({ 内贸: [], 外贸: [MVP, 雄鹰] })).toEqual({ ok: true });
  当(市场, "市场");
});


const 进公海 = async (P: string, 恢复: boolean) => {
  const p = await prisma.project.findUniqueOrThrow({ where: { id: P } });
  await prisma.project.update({ where: { id: P }, data: { pooledAt: new Date(Date.now() - 60_000) } }); // 线索公海：客户不在客户公海
  if (恢复) await prisma.auditLog.create({ data: { userId: 老板, userName: "老板", action: "pool-restore", entity: "Customer", entityId: null, summary: "恢复", detail: JSON.stringify({ ids: [p.customerId, "other"] }) } });
};
const 预分 = async (uid: string, n: number) => {
  const 月 = new Date().toISOString().slice(0, 7);
  for (let i = 0; i < n; i++) await prisma.entLeadAssign.create({ data: { toUserId: uid, byUserId: 市场, line: "外贸", kind: "营销", counted: true, month: 月, way: "自动分配" } });
};
const 谁拿了 = async (ids: string[]) => (await Promise.all(ids.map(async (id) => (await 项目(id)).ownerId)));

describe("恢复后的分配计入本月已分（E-666 七）", () => {
  it("批量恢复 3 位、候选本月已分 2/1/0：不全给一人，已分少的先给，每人 +1 递进", async () => {
    await 预分(外一, 2); await 预分(外二, 1);
    const ids: string[] = [];
    for (const n of ["恢复甲", "恢复乙", "恢复丙"]) { const P = await 建项目(n, { pooledAt: new Date(), ownerId: "" }); await 进公海(P, true); ids.push(P); }
    当(老板, "老板");
    const r = await 批量自动分配(ids, { 项目: true });
    if (!r.ok) throw new Error(r.error);
    expect(r.结果.every((x) => x.ok)).toBe(true);
    const 人们 = await 谁拿了(ids);
    expect(new Set(人们).size).toBeGreaterThan(1);
    expect(人们[0]).toBe(外三); // 已分 0 的先给
    expect(人们).toEqual([外三, 外二, 外三]);
    expect(await 本月已分(外三)).toBe(2);
    expect(await 本月已分(外二)).toBe(2);
    expect(await 本月已分(外一)).toBe(2);
  });

  it("恢复后分给他：本月已分 +1，分配记录 counted=true", async () => {
    const P = await 建项目("恢复单条", { pooledAt: new Date(), ownerId: "" }); await 进公海(P, true);
    const before = await 本月已分(外一);
    当(老板, "老板");
    const r = await 批量自动分配([P], { 项目: true });
    if (!r.ok) throw new Error(r.error);
    const 行 = await prisma.entLeadAssign.findFirstOrThrow({ where: { projectId: P } });
    expect(行.counted).toBe(true);
    expect(await 本月已分(行.toUserId)).toBe(before + 1);
  });

  it("对照：没恢复过的公海分配照旧不计本月已分", async () => {
    const P = await 建项目("普通公海", { pooledAt: new Date(), ownerId: "" }); await 进公海(P, false);
    当(老板, "老板");
    const r = await 批量自动分配([P], { 项目: true });
    if (!r.ok) throw new Error(r.error);
    const 行 = await prisma.entLeadAssign.findFirstOrThrow({ where: { projectId: P } });
    expect(行.counted).toBe(false);
  });
});
