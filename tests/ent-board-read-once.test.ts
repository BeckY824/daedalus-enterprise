import { beforeEach, describe, expect, it, vi } from "vitest";

// vitest 里 react cache 是直通的，换成真的记（等于一直在同一次打开里）；次.号 加一 = 新一次打开
const 次 = vi.hoisted(() => ({ 号: 0 }));
vi.mock("react", async (orig) => ({
  ...(await orig<typeof import("react")>()),
  cache: (fn: () => unknown) => {
    let 号 = -1, 值: unknown;
    return () => (号 === 次.号 ? 值 : ((号 = 次.号), (值 = fn())));
  },
}));
const 库 = vi.hoisted(() => ({ 指纹: "a" as string | null, 时刻次: 0, 项目次: 0, 导入: null as string | null }));
vi.mock("@/lib/home-cache", async (orig) => ({ ...(await orig<typeof import("@/lib/home-cache")>()), 库指纹: () => 库.指纹 }));
vi.mock("@/packs/finance/lib/board/order-age-db", () => ({ 取新老单时刻: async (ids: string[]) => (库.时刻次++, new Map(ids.map((id) => [id, { id }]))) }));
vi.mock("@/packs/finance/lib/board/order-age", () => ({ 是老单: (x: { id: string }) => x.id === "老" }));
const 假库 = vi.hoisted(() => () => ({
  project: { findUnique: async ({ where }: { where: { id: string } }) => (库.项目次++, where.id === "没有" ? null : { id: where.id, importBatch: 库.导入, importedAt: null, createdAt: new Date(1_700_000_000_000), productNeeds: null }) },
  entDictItem: { findMany: async () => [] },
  setting: { findUnique: async () => null, findMany: async () => [], findFirst: async () => null },
}));
const 主库 = vi.hoisted(() => ({ 值: null as unknown }));
vi.mock("@/lib/prisma", () => ({ prisma: (主库.值 = 假库()), defaultClient: 主库.值 }));
vi.mock("@/lib/project-core/org-rules-store", () => ({ 事务里读组织规则: async () => ({ 超时回收: { 起算日: null } }) }));

import { 老单吗 } from "@/packs/finance/lib/board/stage-receivable";
import { 底价情况 } from "@/packs/finance/lib/board/price-relief";

type 库参 = Parameters<typeof 底价情况>[1];
beforeEach(() => { 次.号++; Object.assign(库, { 指纹: "a", 时刻次: 0, 项目次: 0, 导入: null }); });

describe("项目详情几张卡共用的两处取数：同一次打开只读一遍（T-0747）", () => {
  it("老单吗：同一单问四次只读一次；别的单各读各的，结果不串", async () => {
    expect(await Promise.all([老单吗("老"), 老单吗("老"), 老单吗("老"), 老单吗("老")])).toEqual([true, true, true, true]);
    expect(库.时刻次).toBe(1);
    expect(await 老单吗("新")).toBe(false);
    expect(库.时刻次).toBe(2);
  });
  it("底价情况：同一单只读一次；没有这单回 null", async () => {
    const [甲, 乙] = await Promise.all([底价情况("p1", 主库.值 as 库参), 底价情况("p1", 主库.值 as 库参)]);
    expect([甲, 乙]).toEqual([{ 历史: false, 类: "没选" }, { 历史: false, 类: "没选" }]);
    expect(库.项目次).toBe(1);
    expect(await 底价情况("没有", 主库.值 as 库参)).toBeNull();
  });
  it("两次打开各读一次", async () => {
    await 老单吗("老"); await 底价情况("p1", 主库.值 as 库参);
    次.号++;
    await 老单吗("老"); await 底价情况("p1", 主库.值 as 库参);
    expect([库.时刻次, 库.项目次]).toEqual([2, 2]);
  });
  it("中途有人写了库：再问读到新值", async () => {
    expect((await 底价情况("p1", 主库.值 as 库参))!.历史).toBe(false);
    Object.assign(库, { 指纹: "b", 导入: "批次" });
    expect((await 底价情况("p1", 主库.值 as 库参))!.历史).toBe(true);
  });
  it("事务里传进来的库不记，每次现读", async () => {
    const tx = 假库() as unknown as 库参;
    await 底价情况("p1", tx); await 底价情况("p1", tx);
    expect(库.项目次).toBe(2);
  });
});
