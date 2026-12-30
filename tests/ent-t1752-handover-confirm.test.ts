/** T-1752 交接甲：离职交接发起、确认带跨线确认（走真动作）。数据全是编的，不依赖今天 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "boss", email: "boss", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, requireAdmin: async () => mocks.user }));
vi.mock("@/lib/business", async (原) => { const m = await 原<typeof import("@/lib/business")>(); return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) }; });

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 交接客户 } from "@/app/(app)/projects/handover/actions";

let 走 = "", 接 = "", 客 = "";
const 建人 = async (email: string, bizRole: string, line: "内贸" | "外贸", active = true, managerId: string | null = null, role = "SALES") => {
  const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x", active } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole, line, managerId } });
  return id;
};
/** 动作末尾的 确认 参数还没实现 */
const 发起 = 交接客户 as unknown as (from: string, c: string, to: string, 确认?: unknown) => ReturnType<typeof 交接客户>;

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  mocks.user.id = await 建人("boss", "director", "内贸", true, null, "ADMIN");
  走 = await 建人("gone", "sales", "内贸", false, mocks.user.id);
  接 = await 建人("to", "sales", "外贸", true, mocks.user.id);
  客 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13900000001", salesOwnerId: 走, bizLine: "内贸" } })).id;
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("交一位客户给另一条线", () => {
  it("带了确认：放行，lineConfirm 写进单子", async () => {
    const 确认 = [{ 种: "客户", id: 客, 原负责人: 走, 原线: "内贸", 新线: "外贸" }];
    const r = await 发起(走, 客, 接, 确认);
    expect(r).toMatchObject({ ok: true });
    const h = await prisma.entHandover.findFirstOrThrow({ where: { toUserId: 接 } });
    expect(JSON.parse(h.lineConfirm ?? "null")).toEqual(确认);
  });
  it("没带：拒，写还差几处要选业务线", async () => {
    const r = await 发起(走, 客, 接);
    expect(r.ok).toBe(false);
    expect(r.ok ? "" : r.error).toMatch(/1 处.*业务线/);
    expect(await prisma.entHandover.count()).toBe(0);
  });
});
