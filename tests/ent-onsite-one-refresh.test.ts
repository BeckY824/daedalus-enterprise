import { beforeEach, expect, it, vi } from "vitest";
/* T-1005：驻场暂缓开 / 撤 / 续办成后，动作自己不让设置整页重算（不 revalidatePath），带回卡片要的几行；整页由页面 router.refresh 取一次 */
const 桩 = vi.hoisted(() => ({ 刷: vi.fn(), 撤: vi.fn(), 读: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: 桩.刷 }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "admin" }) }));
vi.mock("@/lib/enterprise/org", async (o) => ({ ...(await o() as object), 权限组织: async () => null }));
vi.mock("@/lib/enterprise/permissions", async (o) => ({ ...(await o() as object), 能改后台设置: () => true }));
vi.mock("@/lib/enterprise/tri-state-onsite", async (o) => ({ ...(await o() as object), 撤驻场暂缓: 桩.撤, 开驻场暂缓: 桩.撤, 续驻场暂缓: 桩.撤, 读驻场暂缓: 桩.读 }));
import { 三态开驻场暂缓, 三态撤驻场暂缓, 三态续驻场暂缓 } from "@/app/(app)/customers/tri-state-actions";

const 成 = { ok: true, 到期日: "2000-01-15", 提示: "没能通知到某某" };
beforeEach(() => {
  桩.刷.mockReset(); 桩.撤.mockReset().mockResolvedValue(成);
  桩.读.mockReset().mockResolvedValue({ 当前们: [{ userId: "u2", 起日: "2000-01-01", 到期日: "2000-01-15", 续了几次: 0 }], 历史: [] });
});

it("开、撤、续办成：不重算整页，带回最新几行，原来的结果和提示照旧", async () => {
  for (const 动 of [() => 三态撤驻场暂缓("u1", "填错了", "2000-01-01", true), () => 三态开驻场暂缓("u1", "2000-01-01"), () => 三态续驻场暂缓("u1")]) {
    expect(await 动()).toEqual({ ...成, 概览: [expect.objectContaining({ 态: "已到期", userId: "u2" })] });
  }
  expect(桩.刷).not.toHaveBeenCalled();
});

it("没成（两窗并点后到的那个）：原话照回，不读、不刷新", async () => {
  桩.撤.mockResolvedValue({ ok: false, error: "这一段暂缓刚被改过，请刷新后再看" });
  expect(await 三态撤驻场暂缓("u1", "填错了", "2000-01-01", true)).toEqual({ ok: false, error: "这一段暂缓刚被改过，请刷新后再看" });
  expect(桩.读).not.toHaveBeenCalled();
  expect(桩.刷).not.toHaveBeenCalled();
});

it("已经办成、几行没读出来：照样回成功", async () => {
  桩.读.mockRejectedValue(new Error("x"));
  expect(await 三态撤驻场暂缓("u1", "填错了", "2000-01-01", true)).toMatchObject(成);
});
