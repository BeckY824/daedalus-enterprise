/**
 * T-1752 跨线预看（只读动作）：和真转同一组造数，预看说能转的真转也成、说拒的真转也拒。数据全是编的，不依赖今天。
 */
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
vi.mock("next/cache", () => ({ revalidatePath() {}, revalidateTag() {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
const 当前 = vi.hoisted(() => ({ 我: { id: "sys", name: "sys", role: "SALES" } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => 当前.我, getCurrentUser: async () => 当前.我 }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 规则 } from "@/lib/enterprise/rules";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { assignSalesOwner } from "@/app/(app)/customers/actions";
import { 编辑项目 } from "@/app/(app)/projects/actions";
import { 跨线预看 } from "@/lib/enterprise/cross-line-preview";
import { 市场混批话 } from "@/lib/enterprise/cross-line-transfer";
import { 待审核 } from "@/lib/enterprise/handover-db";
import { 权限组织 } from "@/lib/enterprise/org";
import { 转项目可选的人 } from "@/lib/enterprise/project-transfer-people";
import type { 线确认 } from "@/lib/enterprise/cross-line-confirm";

type 线 = "内贸" | "外贸";
const 人们: [string, string, 线 | null, string | null][] = [
  ["sys", "director", null, null],
  ["mgr", "sales_mgr", null, null],
  ["mk", "marketing_mgr", null, null],
  ["n1", "sales", "内贸", "mgr"], ["n2", "sales", "内贸", "mgr"],
  ["w1", "sales", "外贸", "mgr"],
];

beforeAll(() => { vi.stubEnv("CRM_ENTERPRISE", "1"); });
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });
beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  await prisma.user.createMany({ data: 人们.map(([id]) => ({ id, name: id, email: `${id}@x`, password: "x", role: "SALES" })) });
  await prisma.entMember.createMany({ data: 人们.map(([userId, bizRole, line, managerId]) => ({ userId, bizRole, line, managerId })) });
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
}, 60_000);

const 客 = (id: string, ownerId: string, bizLine: string | null) => prisma.customer.create({ data: { id, name: `名-${id}`, phone: "", salesOwnerId: ownerId, bizLine } });
const 项 = (id: string, customerId: string, ownerId: string, bizLine: string | null) => prisma.project.create({ data: { id, name: id, customerId, ownerId, creatorId: ownerId, bizLine, phase: "商机", node: "痛点挖掘" } });
const 身份 = <T,>(我: string, fn: () => Promise<T>) => {
  当前.我 = { id: 我, name: 我, role: "SALES" };
  忘掉企业版范围();
  return 以谁的身份(我, fn);
};
type 预 = Awaited<ReturnType<typeof 跨线预看>>;
/** 页面会交的确认：需确认各位的对象，逐个选接手人的线 */
const 照选 = (r: 预, 新线: 线): 线确认[] => r.位们.filter((x) => x.需确认).flatMap((x) => x.对象.map((o) => ({ ...o, 新线 })));

/** 预看一次、同一组造数真转一次：成败和拒话一致 */
const 对照 = async (我: string, ids: string[], 到: string, 新线: 线) => {
  const 看 = await 身份(我, () => 跨线预看(到, { 客户: ids }));
  const 真 = await 身份(我, () => assignSalesOwner(ids, 到, null, undefined, { 说明: "客户要求换人对接", 确认: 照选(看, 新线) }));
  expect(真.ok).toBe(看.拒 === null);
  if (!真.ok) expect(真.error).toBe(看.拒);
  expect(看.能发起).toBe(看.拒 === null);
  return 看;
};

it("同线：不用确认，真转也成", async () => {
  await 客("c", "n1", "内贸"); await 项("p", "c", "n1", "内贸");
  const 看 = await 对照("mgr", ["c"], "n2", "内贸");
  expect(看.拒).toBeNull();
  expect(看.位们.map((x) => [x.客户id, x.需确认, x.客户名])).toEqual([["c", false, "名-c"]]);
});

it("内贸客户给外贸人：要确认，建议线按地址；预看不写库", async () => {
  await 客("c", "n1", "内贸"); await 项("p", "c", "n1", "内贸");
  await prisma.customer.update({ where: { id: "c" }, data: { addrCountry: "德国" } });
  const 看 = await 身份("mgr", () => 跨线预看("w1", { 客户: ["c"] }));
  expect(看).toMatchObject({ 能发起: true, 拒: null, 位们: [{ 客户id: "c", 需确认: true, 建议线: "外贸" }] });
  expect(看.位们[0].对象.map((o) => o.id).sort()).toEqual(["c", "p"]);
  expect((await prisma.customer.findUniqueOrThrow({ where: { id: "c" } })).salesOwnerId).toBe("n1");
  await 对照("mgr", ["c"], "w1", "外贸");
});

it("负责人本人、不是上级：客户能跨线发起（先由上级审核），预看和真转一致", async () => {
  await 客("c", "n1", "内贸");
  const 看 = await 对照("n1", ["c"], "w1", "外贸");
  expect(看).toMatchObject({ 能发起: true, 拒: null });
  expect((await prisma.customer.findUniqueOrThrow({ where: { id: "c" } })).salesOwnerId).toBe("n1"); // 审过、接手人确认了才换
  expect(await prisma.entHandover.count({ where: { status: "待审核" } })).toBe(1);
});

it("整批市场的客户：不走确认", async () => {
  await 客("c", "mk", "外贸");
  const 看 = await 对照("sys", ["c"], "w1", "外贸");
  expect(看.拒).toBeNull();
  expect(看.位们.map((x) => x.需确认)).toEqual([false]);
});

it("整批市场、接手人不同线：拒话同真转", async () => {
  await 客("c", "mk", "外贸");
  const 看 = await 对照("sys", ["c"], "n1", "内贸");
  expect(看.拒).not.toBeNull();
  expect(看.位们.map((x) => x.需确认)).toEqual([false]);
});

it("市场和跨线客户混批：拒", async () => {
  await 客("c", "mk", "外贸"); await 客("d", "n1", "内贸");
  const 看 = await 对照("sys", ["c", "d"], "w1", "外贸");
  expect(看.拒).toBe(市场混批话);
});

it("看不见的客户、项目：不回内容", async () => {
  await 客("c", "n1", "内贸"); await 项("p", "c", "n1", "内贸");
  await setSetting(规则.按组织看客户.key, true);
  invalidateSettingsCache(); 忘掉企业版范围();
  const 空 = { 位们: [], 能发起: true, 拒: null };
  expect(await 身份("n2", () => 跨线预看("w1", { 客户: ["c"] }))).toEqual(空);
  expect(await 身份("n2", () => 跨线预看("w1", { 项目: ["p"] }))).toEqual(空);
});

it("看不见的随转项目：不带进范围", async () => {
  await setSetting(规则.按组织看客户.key, true);
  invalidateSettingsCache(); 忘掉企业版范围();
  await 客("c", "n2", "内贸"); await 客("d", "n1", "内贸"); await 项("q", "d", "n1", "内贸");
  const 看 = await 身份("n2", () => 跨线预看("w1", { 客户: ["c"], 随转: ["q"] }));
  expect(看.位们.flatMap((x) => x.对象.map((o) => o.id))).toEqual(["c"]);
});

it("看得到客户、没资格转的组员：客户下自己看不到的项目不带出来（不管要不要确认）", async () => {
  await setSetting(规则.按组织看客户.key, true);
  invalidateSettingsCache(); 忘掉企业版范围();
  await 客("c", "n1", "内贸"); await 项("p", "c", "n1", "内贸"); await 项("q", "c", "n1", "内贸");
  await prisma.projectMember.create({ data: { projectId: "p", userId: "n2", inviteStatus: "JOINED" } });
  expect(await 身份("n2", () => prisma.customer.count({ where: { id: "c" } }))).toBe(1);
  for (const 到 of ["w1", "mk"]) {
    const 看 = await 身份("n2", () => 跨线预看(到, { 客户: ["c"] }));
    expect(看.位们.flatMap((x) => x.对象.map((o) => o.id))).not.toContain("q");
    expect(JSON.stringify(看)).not.toContain('"q"');
  }
  // 直属上级照旧看得到每一个
  expect((await 身份("mgr", () => 跨线预看("w1", { 客户: ["c"] }))).位们[0].对象.map((o) => o.id).sort()).toEqual(["c", "p", "q"]);
});

it("每个对象带名字：客户名、项目名", async () => {
  await 客("c", "n1", "内贸"); await 项("p", "c", "n1", "内贸");
  await prisma.project.update({ where: { id: "p" }, data: { name: "项-甲" } });
  const 看 = await 身份("mgr", () => 跨线预看("w1", { 客户: ["c"] }));
  expect(看.位们[0].对象.map((o) => [o.种, o.名])).toEqual([["客户", "名-c"], ["项目", "项-甲"]]);
});

it.each([["客户", "n2"], ["客户", "w1"], ["项目", "n2"], ["项目", "w1"]] as const)("超过 200 个%s转给 %s：有要确认的才回请分批", async (种, 到) => {
  const ids = Array.from({ length: 201 }, (_, i) => `x${i}`);
  await prisma.customer.createMany({ data: ids.map((id) => ({ id, name: `名-${id}`, phone: "", salesOwnerId: "n1", bizLine: "内贸" })) });
  if (种 === "项目") await prisma.project.createMany({ data: ids.map((id) => ({ id, name: id, customerId: id, ownerId: "n1", creatorId: "n1", bizLine: "内贸", phase: "商机", node: "痛点挖掘" })) });
  const 看 = await 身份("mgr", () => 跨线预看(到, 种 === "客户" ? { 客户: ids } : { 项目: ids }));
  if (到 === "w1") expect(看).toEqual({ 位们: [], 能发起: false, 拒: "一次最多转 200 位，请分批转" });
  else {
    expect(看).toMatchObject({ 能发起: true, 拒: null });
    expect(看.位们.filter((x) => x.需确认)).toEqual([]);
  }
});

it("已归接手人的不算", async () => {
  await 客("c", "w1", "内贸");
  expect(await 身份("sys", () => 跨线预看("w1", { 客户: ["c"] }))).toEqual({ 位们: [], 能发起: true, 拒: null });
});

it("项目页转让下拉：负责人本人、直属上级两条线都列；不相干的同事只列同线和现任（和服务端同一个判断）", async () => {
  await 客("c", "n1", "内贸"); await 项("p", "c", "n1", "内贸");
  const p = await prisma.project.findUniqueOrThrow({ where: { id: "p" }, select: { ownerId: true, bizLine: true, pooledAt: true } });
  const 列 = (我: string) => 身份(我, async () => 转项目可选的人(["n1", "n2", "w1"].map((id) => ({ id })), (await 权限组织())!, 我, p).map((u) => u.id));
  expect(await 列("n1")).toEqual(["n1", "n2", "w1"]);
  expect(await 列("mgr")).toEqual(["n1", "n2", "w1"]);
  expect(await 列("n2")).toEqual(["n1", "n2"]);
});

it.each([["mgr", "w1", "外贸"], ["n1", "w1", "外贸"], ["n1", "n2", "内贸"], ["n2", "w1", "外贸"]] as const)("项目单转 %s → %s：预看和真转一致", async (我, 到, 新线) => {
  await 客("c", "n1", "内贸"); await 项("p", "c", "n1", "内贸");
  const 看 = await 身份(我, () => 跨线预看(到, { 项目: ["p"] }));
  const 真 = await 身份(我, () => 编辑项目("p", { ownerId: 到, 确认: 照选(看, 新线) }));
  expect(真.ok).toBe(看.拒 === null);
  // 不相干的同事两边都拒、话不同：预看只管跨线这一关，转让权限由真转拦（见 cross-line-preview 头注）
  if (!真.ok && 我 !== "n2") expect(真.error).toBe(看.拒);
  // 本人跨线也能发起，由直属上级审（T-1777）；没审完负责人不变
  if (我 === "n2") expect(看.拒).not.toBeNull(); else expect(看.拒).toBeNull(); // 不相干的同事也拒
  const 主 = (await prisma.project.findUniqueOrThrow({ where: { id: "p" } })).ownerId;
  const 单 = await prisma.entHandover.findMany({ select: { status: true, projectIds: true } });
  if (我 === "n1") { expect(主).toBe("n1"); expect(单).toEqual([{ status: 待审核, projectIds: JSON.stringify(["p"]) }]); }
  else { expect(主).toBe(我 === "n2" ? "n1" : 到); expect(单).toEqual([]); }
});
