/**
 * 1215A-18b：新线索「分配 / 改派 / 自动分配」补上虚线上级只读（Even E-1226 二：虚线上级编辑、删除、转让、记跟进都不给，「改派」是漏口）。
 *   - 项目已有负责人、不在公海、不是待分配（= 已分给人），对负责人只是虚线上级的人：单条分配、单条自动分配、批量自动分配都拒，话 = 现成的 虚线上级只读转让话
 *   - 照旧：本线实线下属、待分配的、系统管理员、市场管理（P-转-40）
 *   - 系统动作（定时分配、超时转出、重复咨询转出）不走这道判定：它们不经过这三个入口，由 虚线只读挡 的注释写明
 * 时间不依赖真实今天（只用库里默认值）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { setSetting } from "@/lib/settings";
import { resetDb } from "./reset";
import { 分配线索, 自动分配线索, 批量自动分配, 设线部门 } from "@/app/(app)/leads/assign-actions";
import { 不设配额key, 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 规则 } from "@/lib/enterprise/rules";
import { 虚线上级只读转让话 } from "@/lib/enterprise/permissions";
import { 等通知推完 } from "@/lib/enterprise/notify";

const 当 = (id: string, name: string) => { mocks.user = { ...mocks.user, id, name }; };
let 系统: string, 总内: string, 内销: string, 内二: string, 外虚: string, 外虚下: string, 外一: string, 市场: string, 市场虚下: string;
let 序 = 0;

/** 一条新线索（线索阶段的项目）：负责人 = ownerId；待分配 = 标了待分配 */
const 建 = async (线: "内贸" | "外贸", ownerId: string, 额外: { awaitAssignAt?: Date } = {}) => {
  const 客户 = (await prisma.customer.create({ data: { name: `客户${++序}`, phone: `1390000${String(序).padStart(4, "0")}`, salesOwnerId: ownerId, bizLine: 线 } })).id;
  return (await prisma.project.create({ data: { name: `线索${序}`, customerId: 客户, ownerId, creatorId: ownerId, bizLine: 线, ...额外 } })).id;
};
const 造 = async (key: string, name: string, bizRole: string, extra: { managerId?: string; dottedManagerId?: string }) => {
  const id = (await prisma.user.create({ data: { email: key, name, title: "", role: "SALES", password: "x", active: true } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole, line: "内贸", managerId: extra.managerId ?? null, dottedManagerId: extra.dottedManagerId ?? null } });
  return id;
};
const 项目 = (id: string) => prisma.project.findUniqueOrThrow({ where: { id } });

beforeEach(async () => {
  await resetDb();
  const MVP = (await prisma.entDept.create({ data: { name: "外贸MVP" } })).id;
  const 人 = async (email: string, name: string, bizRole: string, extra: { line?: string; deptId?: string; managerId?: string; dottedManagerId?: string } = {}) => {
    const id = (await prisma.user.create({ data: { email, name, title: "", role: "SALES", password: "x", active: true } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole, line: extra.line ?? null, deptId: extra.deptId ?? null, managerId: extra.managerId ?? null, dottedManagerId: extra.dottedManagerId ?? null } });
    return id;
  };
  系统 = await 人("sys", "系统", "director");
  总内 = await 人("zn", "内线总", "director", { line: "内贸" });
  内销 = await 人("nx", "内销", "sales", { line: "内贸", managerId: 总内 });
  内二 = await 人("n2", "内二", "sales", { line: "内贸" });
  外虚 = await 人("wx", "外虚", "sales_mgr", { line: "外贸", dottedManagerId: 总内 });
  外虚下 = await 人("wxx", "外虚下", "sales", { line: "外贸", deptId: MVP, managerId: 外虚 });
  外一 = await 人("w1", "外一", "sales", { line: "外贸", deptId: MVP });
  市场 = await 人("mkt", "市场", "marketing_mgr");
  市场虚下 = await 人("mx", "市场虚下", "sales", { line: "外贸", deptId: MVP, dottedManagerId: 市场 });
  for (const k of [规则.按组织看客户.key, 规则.线索分配.key]) await setSetting(k, true);
  await setSetting(不设配额key, true);
  当(系统, "系统");
  expect(await 设线部门({ 内贸: [], 外贸: [MVP] })).toEqual({ ok: true });
});
afterEach(async () => { await 等通知推完(); });

describe("虚线上级只读：已分给销售的新线索不能改派", () => {
  it("单条分配：拒，话 = 虚线上级只读转让话；负责人不变、没有分配记录", async () => {
    const P = await 建("外贸", 外虚下);
    当(总内, "内线总");
    const r = await 分配线索({ projectId: P, toUserId: 外一, 原负责人: 外虚下 });
    expect(r).toEqual({ ok: false, error: 虚线上级只读转让话 });
    expect((await 项目(P)).ownerId).toBe(外虚下);
    expect(await prisma.entLeadAssign.count()).toBe(0);
  });

  it("单条自动分配：直接调接口也拒（不靠按钮收起）", async () => {
    const P = await 建("外贸", 外虚);
    当(总内, "内线总");
    const r = await 自动分配线索(P, { 项目: true, 原负责人: 外虚 });
    expect(r).toMatchObject({ ok: false, error: 虚线上级只读转让话 });
    expect((await 项目(P)).ownerId).toBe(外虚);
    expect(await prisma.entLeadAssign.count()).toBe(0);
  });

  it("批量自动分配：逐行判，虚线下属名下的两条拦、每条写原因；待分配的那条照分", async () => {
    const 虚一 = await 建("外贸", 外虚下);
    const 虚二 = await 建("外贸", 外虚);
    const 待 = await 建("内贸", 内销, { awaitAssignAt: new Date(1_000_000_000_000) });
    当(总内, "内线总");
    const r = await 批量自动分配([虚一, 虚二, 待], { 项目: true, 原负责人们: { [虚一]: 外虚下, [虚二]: 外虚 }, 原待分配们: { [待]: true } });
    if (!r.ok) throw new Error(r.error);
    expect(r.结果.map((x) => ({ id: x.leadId, ok: x.ok }))).toEqual([{ id: 虚一, ok: false }, { id: 虚二, ok: false }, { id: 待, ok: true }]);
    expect(r.结果.filter((x) => !x.ok).every((x) => !x.ok && x.error === 虚线上级只读转让话)).toBe(true);
    expect((await 项目(虚一)).ownerId).toBe(外虚下);
    expect((await 项目(虚二)).ownerId).toBe(外虚);
    expect((await 项目(待)).awaitAssignAt).toBeNull(); // 待分配的分出去了
    expect(await prisma.entLeadAssign.count()).toBe(1);
  });
});

describe("照旧能分", () => {
  it("本线实线下属名下的新线索：总管理照旧能改派（单条、自动）", async () => {
    const P = await 建("内贸", 内销);
    当(总内, "内线总");
    expect(await 分配线索({ projectId: P, toUserId: 内二, 原负责人: 内销 })).toEqual({ ok: true });
    expect((await 项目(P)).ownerId).toBe(内二);
    const Q = await 建("内贸", 内销);
    const r = await 自动分配线索(Q, { 项目: true, 原负责人: 内销 });
    expect(r.ok).toBe(true);
  });

  it("待分配的新线索（负责人那一格只是建的人占着）：照旧能分，哪怕建的人是别线虚线下属", async () => {
    const P = await 建("外贸", 外虚下, { awaitAssignAt: new Date(1_000_000_000_000) });
    当(总内, "内线总");
    const r = await 分配线索({ projectId: P, toUserId: 外一, 原负责人: null, 原待分配: true });
    expect(JSON.stringify(r)).not.toContain("虚线上级");
  });

  it("系统管理员：虚线下属名下的照旧能改派", async () => {
    const P = await 建("外贸", 外虚下);
    当(系统, "系统");
    expect(await 分配线索({ projectId: P, toUserId: 外一, 原负责人: 外虚下 })).toEqual({ ok: true });
    expect((await 项目(P)).ownerId).toBe(外一);
  });

  it("市场管理改派照旧（P-转-40）：哪怕对负责人挂着虚线上级的关系，也不按虚线上级只读拦", async () => {
    const P = await 建("外贸", 市场虚下);
    当(市场, "市场");
    const r = await 分配线索({ projectId: P, toUserId: 外一, 原负责人: 市场虚下 });
    expect(JSON.stringify(r)).not.toContain("虚线上级");
    expect(r).toEqual({ ok: true });
    expect((await 项目(P)).ownerId).toBe(外一);
  });
});

describe("隔级实线下属名下、虚线挂在实线下属上（1215A-18c）：销售管理照旧能改派", () => {
  // A 实线管 B、D；B 实线管 C；虚线上级 = D 挂在 B 或 C 上；A 改派 C 名下不拦
  for (const [名, 挂] of [["B 的虚线上级 = D", "B"], ["C 的虚线上级 = D", "C"]] as const) {
    it(`${名}：A 单条改派 C 名下的线索不拦`, async () => {
      const A = await 造("sa", "销管A", "sales_mgr", {});
      const D = await 造("sd", "销D", "sales_mgr", { managerId: A });
      const B = await 造("sb", "销B", "sales", { managerId: A, ...(挂 === "B" ? { dottedManagerId: D } : {}) });
      const C = await 造("sc", "销C", "sales", { managerId: B, ...(挂 === "C" ? { dottedManagerId: D } : {}) });
      const P = await 建("内贸", C);
      当(A, "销管A");
      const r = await 分配线索({ projectId: P, toUserId: 内二, 原负责人: C });
      expect(JSON.stringify(r)).not.toContain("虚线上级");
      expect(r).toEqual({ ok: true });
      expect((await 项目(P)).ownerId).toBe(内二);
      // 批量自动分配同样不拦
      const Q = await 建("内贸", C);
      const b = await 批量自动分配([Q], { 项目: true, 原负责人们: { [Q]: C } });
      if (!b.ok) throw new Error(b.error);
      expect(JSON.stringify(b.结果)).not.toContain("虚线上级");
    });
  }
});

describe("批量自动分配：同一客户两条线索（1215A-18c）", () => {
  it("第一条分给我的虚线下属，第二条随客户过去：第二条报「随客户」，不报虚线上级只读", async () => {
    // 市场成员名下一位客户两条线索；自动分配只挑外虚下（总内的虚线下属的实线下属）
    const 客户 = (await prisma.customer.create({ data: { name: "客户同", phone: "13900009999", salesOwnerId: 市场, bizLine: "外贸" } })).id;
    const 线 = async () => (await prisma.project.create({ data: { name: `同线索${++序}`, customerId: 客户, ownerId: 市场, creatorId: 市场, bizLine: "外贸" } })).id;
    const [L1, L2] = [await 线(), await 线()];
    const 全部 = await prisma.entMember.findMany({ select: { userId: true } });
    await setSetting(自动分配不参与key, 全部.map((x) => x.userId).filter((id) => id !== 外虚下));
    当(总内, "内线总");
    const r = await 批量自动分配([L1, L2], { 项目: true, 原负责人们: { [L1]: 市场, [L2]: 市场 } });
    if (!r.ok) throw new Error(r.error);
    expect(JSON.stringify(r.结果)).not.toContain("虚线上级");
    expect(r.结果.map((x) => x.ok)).toEqual([true, true]);
    expect(r.结果.map((x) => (x.ok ? (x.随客户 ?? false) : null))).toEqual([false, true]);
    expect((await 项目(L1)).ownerId).toBe(外虚下);
    expect((await 项目(L2)).ownerId).toBe(外虚下);
    // 再来一遍：两条都已在虚线下属名下，这时才拦
    当(总内, "内线总");
    const 又 = await 批量自动分配([L1, L2], { 项目: true });
    if (!又.ok) throw new Error(又.error);
    expect(又.结果.every((x) => !x.ok && x.error === 虚线上级只读转让话)).toBe(true);
  });
});
