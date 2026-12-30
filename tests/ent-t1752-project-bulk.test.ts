/**
 * T-1752：项目勾选批量转让、项目页负责人名单接跨线。造数照 ent-t1752-project-transfer，数据全是编的，不依赖今天。
 */
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
vi.mock("next/cache", () => ({ revalidatePath() {}, revalidateTag() {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
const 当前 = vi.hoisted(() => ({ 我: { id: "sys", name: "sys", role: "SALES" } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => 当前.我, getCurrentUser: async () => 当前.我 }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 批量转让项目 } from "@/app/(app)/projects/bulk-transfer-actions";
import { 跨线预看 } from "@/app/(app)/customers/cross-line-preview";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 请上级转话 } from "@/lib/enterprise/cross-line-transfer";
import { 线已变话, type 线确认 } from "@/lib/enterprise/cross-line-confirm";

type 线 = "内贸" | "外贸";
const 人们: [string, string, 线 | null, string | null][] = [
  ["sys", "director", null, null],
  ["mgr", "sales_mgr", null, null],
  ["n1", "sales", "内贸", "mgr"], ["n2", "sales", "内贸", "mgr"],
  ["w1", "sales", "外贸", "mgr"], ["w2", "sales", "外贸", "mgr"],
];

beforeAll(() => { vi.stubEnv("CRM_ENTERPRISE", "1"); });
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });

const 项目 = async (id: string, owner: string, bizLine: 线, customerId = `c-${id}`) => {
  if (!(await prisma.customer.findUnique({ where: { id: customerId } }))) await prisma.customer.create({ data: { id: customerId, name: `名-${customerId}`, phone: "", salesOwnerId: owner, bizLine } });
  await prisma.project.create({ data: { id, name: id, customerId, ownerId: owner, creatorId: owner, bizLine, phase: "商机", node: "痛点挖掘" } });
};
beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  await prisma.user.createMany({ data: 人们.map(([id]) => ({ id, name: id, email: `${id}@x`, password: "x", role: "SALES" })) });
  await prisma.entMember.createMany({ data: 人们.map(([userId, bizRole, line, managerId]) => ({ userId, bizRole, line, managerId })) });
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
}, 60_000);

const 以 = <T,>(我: string, fn: () => Promise<T>) => {
  当前.我 = { id: 我, name: 我, role: "SALES" };
  忘掉企业版范围();
  return 以谁的身份(我, fn);
};
const 确认 = (id: string, 原负责人: string, 原线: 线, 新线: 线): 线确认 => ({ 种: "项目", id, 原负责人, 原线, 新线 });
const 看 = async (id: string) => {
  const p = await prisma.project.findUniqueOrThrow({ where: { id } });
  return `${p.ownerId}/${p.bizLine}`;
};
/** p1 跨线、p2 同线，接手人 w1 */
const 一跨一同 = async () => { await 项目("p1", "n1", "内贸"); await 项目("p2", "w2", "外贸"); };
const 批量 = (我: string, 给: string, 看到: Record<string, string>, 带?: 线确认[]) => 以(我, () => 批量转让项目(Object.keys(看到), 给, 看到, 带));
const 看到 = { p1: "n1", p2: "w2" };

it("带确认：两个都转，跨线那个业务线按选的写", async () => {
  await 一跨一同();
  expect(await 批量("mgr", "w1", 看到, [确认("p1", "n1", "内贸", "外贸")])).toEqual({ ok: true, 转了: 2, 没成: [] });
  expect([await 看("p1"), await 看("p2")]).toEqual(["w1/外贸", "w1/外贸"]);
});

it("跨线没带确认：它留下、话写要确认业务线，同线照转", async () => {
  await 一跨一同();
  expect(await 批量("mgr", "w1", 看到)).toEqual({ ok: true, 转了: 1, 没成: [{ 原因: "跨业务线的要先确认业务线，这个没有转", 个数: 1 }] });
  expect([await 看("p1"), await 看("p2")]).toEqual(["n1/内贸", "w1/外贸"]);
});

it("普通销售：跨线的拒并写请直属上级来转，同线照转", async () => {
  await 项目("p1", "n1", "内贸");
  await 项目("p3", "n1", "外贸");
  expect(await 批量("n1", "n2", { p1: "n1", p3: "n1" }, [])).toEqual({ ok: true, 转了: 1, 没成: [{ 原因: 请上级转话, 个数: 1 }] });
  expect([await 看("p1"), await 看("p3")]).toEqual(["n2/内贸", "n1/外贸"]);
});

it("预看时同线、之后业务线被改：不转那个，话写请刷新重来", async () => {
  await 一跨一同();
  await prisma.project.update({ where: { id: "p2" }, data: { bizLine: "内贸" } });
  expect(await 批量("mgr", "w1", { p2: "w2" }, [])).toEqual({ ok: true, 转了: 0, 没成: [{ 原因: 线已变话, 个数: 1 }] });
  expect(await 看("p2")).toBe("w2/内贸");
});

it("确认过的原线又被改：不转那个，话写请刷新重来", async () => {
  await 一跨一同();
  await prisma.project.update({ where: { id: "p1" }, data: { bizLine: "外贸" } });
  expect(await 批量("mgr", "w1", { p1: "n1" }, [确认("p1", "n1", "内贸", "外贸")])).toEqual({ ok: true, 转了: 0, 没成: [{ 原因: 线已变话, 个数: 1 }] });
  expect(await 看("p1")).toBe("n1/外贸");
});

const 列了 = async (我: string, 给: string, ids: string[]) =>
  (await 以(我, () => 跨线预看(给, { 项目: ids, 批量: true }))).位们.flatMap((x) => x.对象.map((o) => o.id)).sort();

it("批量预看：只列跨线的；同一客户下同线的不带进来，已结束的不列", async () => {
  await 项目("p1", "n1", "内贸", "c");
  await 项目("p2", "w2", "外贸", "c");
  await 项目("p4", "n1", "内贸");
  await prisma.project.update({ where: { id: "p4" }, data: { result: "已成交" } });
  expect(await 列了("mgr", "w1", ["p1", "p2", "p4"])).toEqual(["p1"]);
});

it("批量预看：没资格发起跨线的不列", async () => {
  await 项目("p1", "n1", "内贸");
  expect(await 列了("n1", "w1", ["p1"])).toEqual([]);
});

const 名单 = async (我: string) => {
  const r = await 以(我, () => 读项目详情(当前.我 as Parameters<typeof 读项目详情>[0], "p1"));
  return (r as unknown as { props: { 候选: { id: string }[] } }).props.候选.map((u) => u.id);
};

it("项目页名单：直属上级看得到另一条线，普通销售只见同线", async () => {
  await 项目("p1", "n1", "内贸");
  expect(await 名单("mgr")).toEqual(expect.arrayContaining(["n2", "w1", "w2"]));
  const 自己看 = await 名单("n1");
  expect(自己看).toContain("n2");
  expect(自己看).not.toContain("w1");
});
