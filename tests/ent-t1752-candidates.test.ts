/**
 * T-1752：跨线转让的候选人列出两条线（只读动作）。数据全是编的，不依赖今天。
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 取同线可选人 } from "@/app/(app)/customers/pick-actions";
import { 取改接手人候选 } from "@/app/(app)/customers/handover-pick-actions";

const 以 = <T,>(id: string, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...mocks.user, id, name: id }; 忘掉企业版范围(); return 以谁的身份(id, fn); };
const 客: Record<string, string> = {};
let 项目id = "";

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  for (const [id, bizRole, line, active] of [["boss", "director", null, true], ["n1", "sales", "内贸", true], ["n2", "sales", "内贸", true], ["w1", "sales", "外贸", true], ["both", "sales", null, true], ["bare", null, null, true], ["gone", "sales", "外贸", false]] as const) {
    await prisma.user.create({ data: { id, name: id, email: `${id}@x`, title: "", role: "SALES", password: "x", active } });
    if (bizRole) await prisma.entMember.create({ data: { userId: id, bizRole, line, bothLines: id === "both" } });
  }
  for (const [k, bizLine, owner] of [["内", "内贸", "n1"], ["外", "外贸", "w1"]] as const) 客[k] = (await prisma.customer.create({ data: { name: `客户${k}`, phone: "", salesOwnerId: owner, bizLine } })).id;
  项目id = (await prisma.project.create({ data: { customerId: 客.内, name: "项目甲", ownerId: "n1", creatorId: "n1", bizLine: "内贸" } })).id;
  await setSetting(规则.按组织看客户.key, true); invalidateSettingsCache();
}, 60_000);
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });

const 全员 = ["boss", "n1", "n2", "w1", "both", "bare"].sort();
const 排 = (x: string[] | null) => [...(x ?? [])].sort();
const 内贸人 = ["both", "n1", "n2"]; // 手动指定：同线的，加上勾了两边都做的（T-1755）

describe("取同线可选人", () => {
  it("换人＋两线：两条线的人都在、各带线；线空没勾的标没设、勾了的标两边都做，没设角色的是 null；停用的不在", async () => {
    const r = await 以("boss", () => 取同线可选人({ 客户: [客.内], 换人: true, 两线: true }));
    expect(排(r.可选)).toEqual(全员);
    expect(r.线).toEqual({ boss: "没设", n1: "内贸", n2: "内贸", w1: "外贸", both: "两边都做", bare: null });
    expect(r.话).toBeNull();
  });
  it("不传两线：同线的加上两边都做的、不带线", async () => {
    const r = await 以("boss", () => 取同线可选人({ 客户: [客.内], 换人: true }));
    expect(排(r.可选)).toEqual(内贸人);
    expect(r).not.toHaveProperty("线");
    expect(r).toMatchObject({ 话: null, 各线数: { 内贸: 1, 外贸: 0 } });
  });
  it("公海分配传了两线不认", async () => {
    const r = await 以("boss", () => 取同线可选人({ 客户: [客.内], 公海: true, 两线: true }));
    expect(排(r.可选)).toEqual(内贸人);
    expect(r).not.toHaveProperty("线");
  });
  it("线索分配（传项目）：同线的加上两边都做的", async () => {
    const r = await 以("boss", () => 取同线可选人({ 项目: [项目id], 两线: true }));
    expect(排(r.可选)).toEqual(内贸人);
    expect(r).not.toHaveProperty("线");
  });
  it("一批里两条线都有＋两线：照列，话 = null", async () => {
    const r = await 以("boss", () => 取同线可选人({ 客户: [客.内, 客.外], 换人: true, 两线: true }));
    expect(排(r.可选)).toEqual(全员);
    expect(r).toMatchObject({ 话: null, 各线数: { 内贸: 1, 外贸: 1 } });
  });
  it("看不见的客户编号当没传", async () => {
    const r = await 以("n2", () => 取同线可选人({ 客户: [客.外], 换人: true, 两线: true }));
    expect(r.各线数).toEqual({ 内贸: 0, 外贸: 0 });
    expect(r.放回过).toEqual({});
  });
});

describe("取改接手人候选", () => {
  const 建单 = (kind: "转让" | "离职", way: string | null, counts = "{}") =>
    prisma.entHandover.create({ data: { kind, fromUserId: "n1", toUserId: "n2", byUserId: kind === "离职" ? "boss" : "n1", way, customerIds: JSON.stringify([客.内]), counts } });
  it.each([["转让", null, "n1"], ["离职", "客户", "boss"]] as const)("%s整笔单：两条线都列、带线", async (kind, way, 谁) => {
    const h = await 建单(kind, way);
    const r = await 以(谁, () => 取改接手人候选(h.id));
    if (!r.ok) throw new Error(r.error);
    expect(排(r.可选)).toEqual(全员);
    expect(r.线).toMatchObject({ n2: "内贸", w1: "外贸", both: "两边都做" });
    expect(r.话).toBeNull();
  });
  it("分线行：那条线的加上两边都做的，不带线", async () => {
    const h = await 建单("离职", "分线全部", JSON.stringify({ 分线: 1 }));
    const r = await 以("boss", () => 取改接手人候选(h.id));
    if (!r.ok) throw new Error(r.error);
    expect(排(r.可选)).toEqual(内贸人);
    expect(r).not.toHaveProperty("线");
  });
});
