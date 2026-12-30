/** 合并、撤回、重导前的检查登记表（T-1707）：各包的查法换成假的（不碰库）。 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const 台 = vi.hoisted(() => ({ 查过: [] as string[], 递: [] as unknown[][], 坏: false, 开票: false, 话: null as string | null }));
vi.mock("@/packs/finance/lib/board/merge-money", () => ({ 钱: async (...a: unknown[]) => { 台.递.push(["钱", ...a]); 台.查过.push("钱"); return { 回款: 2, 提成: 1, 合同: 1, 发票: 0, 费用: 0 }; } }));
vi.mock("@/packs/finance/lib/board/shipment-gate", () => ({ 发货堵走: async (...a: unknown[]) => { 台.递.push(["发货", ...a]); 台.查过.push("发货"); return 台.话; } }));
vi.mock("@/packs/finance/lib/board/cancel-revert", () => ({ 取消改回拦: async (...a: unknown[]) => { 台.递.push(["取消", ...a]); 台.查过.push("取消"); if (台.坏) throw new Error("假故障"); return 台.话; } }));
vi.mock("@/packs/finance/lib/invoiced-state", () => ({ 开票按金额开着: () => 台.开票, 已开票了: (p: { invoiced?: boolean }) => !!p.invoiced }));
vi.mock("@/packs/finance/lib/proof-db", () => ({ 改写已开票列: async (行: unknown[]) => 行 }));

import { 过拦, 合并数钱 } from "@/packs/guards";

const 数 = { 有: 0 };
const tx = { project: { count: async (a: { where: { id: string } }) => { 台.递.push(["记录", a.where.id]); 台.查过.push("记录"); return 数.有; } } } as unknown as Parameters<typeof 过拦>[1];
const 位 = { phase: "订单", node: "生产备货" };
const 全问 = (装?: () => boolean) => Promise.all([
  过拦("删前财务记录", tx, "p", {}, 装),
  过拦("删前已开票", tx, "p", { invoiced: true }, 装),
  过拦("改结局", tx, "p", { status: "交付结清" }, 装),
  过拦("导入过备货", tx, "p", { 原: 位, 到: 位, 点交付: true }, 装),
]);

beforeEach(() => { 台.查过 = []; 台.递 = []; 台.坏 = false; 台.开票 = false; 台.话 = "拦住"; 数.有 = 1; });

describe("合并、撤回、重导前的检查", () => {
  it("拦的话原样回来", async () => {
    expect(await 全问()).toEqual(["项目下有财务记录", "项目勾过已开票", "拦住", "拦住"]);
    台.开票 = true;
    expect((await 全问())[1]).toBe("项目已有已开票金额");
  });

  it("递给查法的 id、位置、tx 原样", async () => {
    await 全问();
    await 合并数钱(tx, "p");
    const 递 = Object.fromEntries(台.递.map(([名, ...a]) => [名, a]));
    expect(递["记录"]).toEqual(["p"]);
    expect(递["取消"]).toEqual([tx, "p", "交付结清"]);
    expect(递["发货"]).toEqual([tx, { id: "p", ...位 }, 位, true]);
    expect(递["钱"]).toEqual([tx, "p"]);
    expect(递["取消"][0]).toBe(tx);
    expect(递["发货"][0]).toBe(tx);
    expect(递["钱"][0]).toBe(tx);
  });

  it("没记录、查法放行（财务板块关着时查法回 null）就不拦", async () => {
    台.话 = null; 数.有 = 0;
    expect(await 过拦("删前财务记录", tx, "p", {})).toBeNull();
    expect(await 过拦("删前已开票", tx, "p", { invoiced: false })).toBeNull();
    expect(await 过拦("改结局", tx, "p", { status: "交付结清" })).toBeNull();
  });

  it("检查里抛错往外抛，不吞", async () => {
    台.坏 = true;
    await expect(过拦("改结局", tx, "p", { status: "交付结清" })).rejects.toThrow("假故障");
  });

  it("财务包没装：节点退回不查账，项目照常往回走", async () => {
    expect(await 过拦("节点退回", tx, "p", { p: { id: "p" }, 话: "有账" }, () => false)).toBeNull();
  });

  it("财务包没装：一样也不查，合并数钱记 0", async () => {
    const 没装 = () => false;
    expect(await 全问(没装)).toEqual([null, null, null, null]);
    expect(await 合并数钱(tx, "p", 没装)).toEqual({ 回款: 0, 提成: 0, 合同: 0, 发票: 0, 费用: 0 });
    expect(台.查过).toEqual([]);
  });

  it("装着时合并数钱照原样回", async () => {
    expect(await 合并数钱(tx, "p")).toEqual({ 回款: 2, 提成: 1, 合同: 1, 发票: 0, 费用: 0 });
  });
});
