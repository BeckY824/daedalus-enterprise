import { beforeEach, expect, it, vi } from "vitest";

/* 异议页服务端那一半（T-0903 第二轮）：地址里带不带 tab 要告诉界面；台账只在 tab=special 时查 */
const 台账 = vi.hoisted(() => vi.fn(async () => []));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "u1" }) }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));
vi.mock("@/lib/enterprise/objection", () => ({ 我的异议: async () => ({ 能提: [], 已提: [] }) }));
vi.mock("@/lib/enterprise/objection-judge", () => ({ 待我裁定: async () => [], 待手工退回们: async () => [{ id: "h1" }], 全部待裁定: async () => [], 特殊裁定台账: 台账 }));
vi.mock("@/lib/enterprise/org", () => ({ 读组织: async () => ({}) }));
vi.mock("@/lib/enterprise/tri-state-people", () => ({ 系统管理员们: () => ["u1"] }));
vi.mock("@/app/(app)/objections/ObjectionsView", () => ({ default: () => null }));
import ObjectionsPage from "@/app/(app)/objections/page";

const 进 = async (sp: Record<string, string>) => (await ObjectionsPage({ searchParams: Promise.resolve(sp) })).props as { 带页签: boolean; 首个页签: string; 台账已查: boolean };
beforeEach(() => void 台账.mockClear());

it("不带 tab：不算链接指定的页签，台账不查", async () => {
  expect(await 进({})).toMatchObject({ 带页签: false, 首个页签: "mine", 台账已查: false });
  expect(台账).not.toHaveBeenCalled();
});
it("带 tab：告诉界面听链接的", async () => {
  expect(await 进({ tab: "hand" })).toMatchObject({ 带页签: true, 首个页签: "hand" });
  expect(await 进({ tab: "special", month: "2026-01" })).toMatchObject({ 带页签: true, 首个页签: "special", 台账已查: true });
});
