/**
 * T-0497 审后修复：「没填底价」头部提示自己守隐底价这一道闸。
 * 正常情况下隐底价开着必然每人选也开着（子项），按口径判也会退出；这里把两个开关拆开（假开关），钉住 读底价提示 自己判了隐底价、不靠口径兜底。
 * 不连库读数据，不依赖日期。
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const 开 = vi.hoisted(() => ({ 隐: false }));
vi.mock("@/lib/project/settle-pick-switch", async (原) => ({
  ...(await 原<object>()),
  隐底价开着: () => 开.隐,
  结算口径开关: () => ({ 每人选: false, 隐底价: 开.隐 }), // 故意拆开：每人选关着，口径一路只会是底价
}));
vi.mock("@/lib/enterprise/switch", async (原) => ({ ...(await 原<object>()), 企业版: () => true }));
vi.mock("@/lib/project/settle-switch", () => ({ 结算开着: () => false }));

import { 读底价提示 } from "@/lib/project/commission-db";

const 假库 = { entCommission: { findUnique: async () => null }, setting: { findUnique: async () => null }, user: { findUnique: async () => null } } as never;
const p = { id: "p1", ownerId: "u1", pooledAt: null, phase: "订单", result: null };

beforeEach(() => { 开.隐 = false; });

describe("读底价提示：隐底价自己判", () => {
  it("隐底价开着：订单没底价也不标；关着：标（对照）", async () => {
    开.隐 = true;
    expect(await 读底价提示({ id: "u1", role: "ADMIN" } as never, p, null, 假库)).toBeNull();
    开.隐 = false;
    expect(await 读底价提示({ id: "u1", role: "ADMIN" } as never, p, null, 假库)).not.toBeNull();
  });
});
