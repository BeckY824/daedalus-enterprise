/** T-1752 离职交接「平均交给」带跨线确认（走真动作）。数据全是编的，不依赖今天 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "boss", email: "boss", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, requireAdmin: async () => mocks.user }));
vi.mock("@/lib/business", async (原) => { const m = await 原<typeof import("@/lib/business")>(); return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) }; });

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 交接平均 } from "@/app/(app)/projects/handover/actions";
import { 交接平均预看 } from "@/app/(app)/projects/handover/cross-line-preview";
import { 确认交接 } from "@/app/(app)/customers/handover-actions";
import type { 线确认 } from "@/lib/enterprise/cross-line-confirm";

type 线 = "内贸" | "外贸";
type 分法 = { 接手人: string; 客户: string[] }[];
let 老板 = "", 走 = "", 内 = "", 内2 = "", 外 = "", 外2 = "", 甲 = "", 乙 = "", 甲项 = "", 乙项 = "";
const 建人 = async (email: string, bizRole: string, line: 线, active = true, managerId: string | null = null, role = "SALES") => {
  const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x", active } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole, line, managerId } });
  return id;
};
// 级别定分的顺序：甲（S）发给第一位接手人，乙（A）发给第二位
const 建客户 = async (name: string, phone: string, level: string, bizLine: 线 = "内贸") =>
  (await prisma.customer.create({ data: { name, phone, salesOwnerId: 走, bizLine, extra: { create: { level } } } })).id;
const 建项目 = async (customerId: string) =>
  (await prisma.project.create({ data: { name: "项目甲", customerId, ownerId: 走, creatorId: 走, bizLine: "内贸", phase: "商机", node: "痛点挖掘" } })).id;
const 以 = (id: string, role = "SALES") => Object.assign(mocks.user, { id, role });

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  老板 = await 建人("boss", "director", "内贸", true, null, "ADMIN");
  以(老板, "ADMIN");
  走 = await 建人("gone", "sales", "内贸", false, 老板);
  内 = await 建人("in", "sales", "内贸", true, 老板);
  内2 = await 建人("in2", "sales", "内贸", true, 老板);
  外 = await 建人("out", "sales", "外贸", true, 老板);
  外2 = await 建人("out2", "sales", "外贸", true, 老板);
  甲 = await 建客户("客户甲", "13900000001", "S");
  乙 = await 建客户("客户乙", "13900000002", "A");
  甲项 = await 建项目(甲);
  乙项 = await 建项目(乙);
});
afterEach(() => { vi.unstubAllEnvs(); });

const 认 = (种: "客户" | "项目", id: string, 新线: 线 = "外贸") => ({ 种, id, 原负责人: 走, 原线: "内贸", 新线 }) as 线确认;
const 平均 = (接手: string[], 确认?: unknown, 分法?: 分法, 排除: string[] = []) =>
  (交接平均 as unknown as (...a: unknown[]) => ReturnType<typeof 交接平均>)(走, 接手, 排除, undefined, 确认, 分法);
const 看 = (接手: string[], 排除: string[] = []) => 交接平均预看(走, 接手, 排除);
const 话 = (r: { ok: boolean; error?: string }) => (r.ok ? "" : r.error);
const 单们 = async () => Object.fromEntries((await prisma.entHandover.findMany()).map((h) => [h.toUserId, JSON.parse(h.lineConfirm ?? "null")]));
const 归 = async () => ({
  客户: await Promise.all([甲, 乙].map(async (id) => { const c = await prisma.customer.findUniqueOrThrow({ where: { id } }); return [c.salesOwnerId, c.bizLine]; })),
  项目: await Promise.all([甲项, 乙项].map(async (id) => { const p = await prisma.project.findUniqueOrThrow({ where: { id } }); return [p.ownerId, p.bizLine]; })),
});
const 接手确认 = async () => {
  for (const h of await prisma.entHandover.findMany({ where: { status: "待确认" } })) {
    以(h.toUserId!);
    expect(await 确认交接(h.id)).toMatchObject({ ok: true });
  }
};
const 一行没写 = async () => expect(await prisma.entHandover.count()).toBe(0);
const 法 = (...组: [string, string[]][]): 分法 => 组.map(([接手人, 客户]) => ({ 接手人, 客户 }));

describe("平均交给：有人分到别线的客户", () => {
  it("没带确认：按分到谁算还有几处，整批拒、一行没写", async () => {
    expect(话(await 平均([内, 外]))).toBe("还有 2 处要选业务线，没有发起");
    await 一行没写();
  });
  it("带齐确认和分法：只有别线那张单带自己那几条，确认后线照改", async () => {
    const 确认 = [认("客户", 乙), 认("项目", 乙项, "内贸")];
    expect(await 平均([内, 外], 确认, 法([内, [甲]], [外, [乙]]))).toMatchObject({ ok: true });
    expect(await 单们()).toEqual({ [内]: null, [外]: 确认 });
    await 接手确认();
    expect(await 归()).toEqual({ 客户: [[内, "内贸"], [外, "外贸"]], 项目: [[内, "内贸"], [外, "内贸"]] });
  });
  it("两位接手人都别线：每张单各带自己那几条", async () => {
    const 甲认 = [认("客户", 甲), 认("项目", 甲项)];
    const 乙认 = [认("客户", 乙, "内贸"), 认("项目", 乙项, "内贸")];
    expect(await 平均([外, 外2], [...乙认, ...甲认], 法([外, [甲]], [外2, [乙]]))).toMatchObject({ ok: true });
    const 单 = await 单们();
    expect(单[外]).toHaveLength(2);
    expect(单[外]).toEqual(expect.arrayContaining(甲认));
    expect(单[外2]).toEqual(expect.arrayContaining(乙认));
    await 接手确认();
    expect(await 归()).toEqual({ 客户: [[外, "外贸"], [外2, "内贸"]], 项目: [[外, "外贸"], [外2, "内贸"]] });
  });
  it.each<[string, () => unknown[], RegExp]>([
    ["少一条", () => [认("客户", 乙)], /还有 1 处要选业务线/],
    ["多一条（同线接手人那位不用确认）", () => [认("客户", 乙), 认("项目", 乙项), 认("客户", 甲)], /刚被改过/],
    ["线名乱写", () => [认("客户", 乙, "别的" as 线), 认("项目", 乙项)], /只能选内贸或外贸/],
    ["不是数组", () => "乱写" as unknown as unknown[], /只能选内贸或外贸/],
  ])("%s：整批拒，一行没写", async (_名, 确认, 期望) => {
    const 前 = await 归();
    expect(话(await 平均([内, 外], 确认(), 法([内, [甲]], [外, [乙]])))).toMatch(期望);
    await 一行没写();
    expect(await 归()).toEqual(前);
  });
  it.each<[string, () => 分法 | undefined]>([
    ["没带分法", () => undefined],
    ["分法对调过", () => 法([内, [乙]], [外, [甲]])],
    ["分法少一位客户", () => 法([内, [甲]])],
    ["分法是乱的", () => "乱写" as unknown as 分法],
  ])("带了确认但%s：拒，说重新看一下", async (_名, 分) => {
    expect(话(await 平均([内, 外], [认("客户", 乙), 认("项目", 乙项)], 分()))).toBe("名单刚变过，请重新看一下");
    await 一行没写();
  });
  it("看过之后名下多出客户：拿旧分法发起被拒", async () => {
    const 前看 = await 看([内, 外]);
    await 建客户("客户丙", "13900000003", "B");
    expect(话(await 平均([内, 外], [认("客户", 乙), 认("项目", 乙项)], 前看.分法))).toBe("名单刚变过，请重新看一下");
    await 一行没写();
  });
});

describe("平均交给：不用确认的照旧", () => {
  it("两条线都有、分下来每人都同线：放行，单上没有 lineConfirm，确认能转", async () => {
    await prisma.customer.update({ where: { id: 乙 }, data: { bizLine: "外贸" } });
    await prisma.project.update({ where: { id: 乙项 }, data: { bizLine: "外贸" } });
    expect((await 看([内, 外])).位们.filter((x) => x.需确认)).toEqual([]);
    expect(await 平均([内, 外])).toMatchObject({ ok: true });
    expect(await 单们()).toEqual({ [内]: null, [外]: null });
    await 接手确认();
    expect(await 归()).toEqual({ 客户: [[内, "内贸"], [外, "外贸"]], 项目: [[内, "内贸"], [外, "外贸"]] });
  });
  it("全同线：不带确认、不带分法照旧发起", async () => {
    expect(await 平均([内, 内2])).toMatchObject({ ok: true, message: "已把 2 位客户、2 个项目 平均交给 2 位，等 TA 们确认后才转过去" });
    expect(await 单们()).toEqual({ [内]: null, [内2]: null });
  });
});

describe("分法预看和一位接手人", () => {
  it("预看回分法和要确认的几处，照着发起能成", async () => {
    const r = await 看([内, 外]);
    expect(r).toMatchObject({ 能发起: true, 拒: null, 分法: 法([内, [甲]], [外, [乙]]) });
    const 要 = r.位们.filter((x) => x.需确认).flatMap((x) => x.对象);
    expect(要.map((o) => o.id).sort()).toEqual([乙, 乙项].sort());
    expect(r.位们.find((x) => x.客户id === 乙)?.客户名).toBeTruthy();
    await 一行没写();
    const 确认 = 要.map((o) => ({ 种: o.种, id: o.id, 原负责人: o.原负责人, 原线: o.原线, 新线: "外贸" as const }));
    expect(await 平均([内, 外], 确认, r.分法)).toMatchObject({ ok: true });
  });
  it("不能办交接的人取不到预看", async () => {
    以(内);
    await expect(看([内, 外])).rejects.toThrow("FORBIDDEN");
  });
  it("一位接手人带单独指定（不走整包）：要确认，不用带分法", async () => {
    expect(话(await 平均([外], undefined, undefined, [甲]))).toBe("还有 2 处要选业务线，没有发起");
    expect(await 平均([外], [认("客户", 乙), 认("项目", 乙项)], undefined, [甲])).toMatchObject({ ok: true });
    expect((await 单们())[外]).toHaveLength(2);
  });
  it("一位接手人没筛选没指定（整包）：确认带给「全部交给」", async () => {
    const 确认 = [认("客户", 甲), 认("客户", 乙), 认("项目", 甲项), 认("项目", 乙项)];
    expect(await 平均([外], 确认)).toMatchObject({ ok: true });
    expect((await 单们())[外]).toEqual(确认);
  });
});
