/**
 * T-0497 审后修复 + T-0696：「没填底价」头部提示自己守隐底价这一道闸（财务、系统管理员和按底价的负责人本人不藏）。
 * 把两个开关拆开（假开关、每人选关着，口径一路只会是底价），钉住 读底价提示 自己判了隐底价、不靠口径兜底。
 * 不连库读数据，不依赖日期。
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const 开 = vi.hoisted(() => ({ 隐: false, 能填结算: false }));
vi.mock("@/lib/project-core/settle-pick-switch", async (原) => ({
  ...(await 原<object>()),
  隐底价开着: () => 开.隐,
  结算口径开关: () => ({ 每人选: false, 隐底价: 开.隐 }),
}));
vi.mock("@/lib/enterprise/switch", async (原) => ({ ...(await 原<object>()), 企业版: () => true }));
vi.mock("@/lib/project-core/settle-switch", () => ({ 结算开着: () => false }));
// 谁算财务：用例里拨（org 给个空壳，只让它不是 null）
vi.mock("@/lib/enterprise/permissions", async (原) => ({
  ...(await 原<object>()),
  能填结算: () => 开.能填结算,
  是系统管理员: () => false,
  能编辑项目: () => true,
}));

import { 读底价提示 } from "@/packs/finance/lib/commission-db";

const 假库 = { projectNodeLog: { findFirst: async () => null }, entCommission: { findUnique: async () => null }, setting: { findUnique: async () => null }, user: { findUnique: async () => null } } as never;
const p = { id: "p1", ownerId: "u1", pooledAt: null, phase: "订单", result: null };
const 组织 = {} as never;

beforeEach(() => { 开.隐 = false; 开.能填结算 = false; });

describe("读底价提示：隐底价自己判", () => {
  it("隐底价开着：销售看别人的订单没底价不标；关着：标（对照）", async () => {
    开.隐 = true;
    expect(await 读底价提示({ id: "u2", role: "SALES" } as never, p, 组织, 假库)).toBeNull();
    开.隐 = false;
    expect(await 读底价提示({ id: "u2", role: "SALES" } as never, p, 组织, 假库)).not.toBeNull();
  });
  it("隐底价开着：负责人本人按底价（没选过 = 底价）照标；财务照标；非销售、不是财务的不标", async () => {
    开.隐 = true;
    expect(await 读底价提示({ id: "u1", role: "SALES" } as never, p, 组织, 假库), "负责人本人").not.toBeNull();
    expect(await 读底价提示({ id: "u9", role: "SALES" } as never, p, 组织, 假库), "非销售、不是财务").toBeNull();
    开.能填结算 = true;
    expect(await 读底价提示({ id: "u9", role: "ADMIN" } as never, p, 组织, 假库), "财务").not.toBeNull();
  });
});
