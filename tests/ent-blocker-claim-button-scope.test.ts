/**
 * 1212A-12 审后修第 2 条：卡点的认领 / 完成按钮和真入口同口径。
 * 混合链上的人（B 的虚线下属 C）名下的卡点，上级 A 看得到（只改看），但认领 / 完成的真入口按原下属范围拦；
 * 按钮以前只看「能写」，看得到的人也出按钮、点了报「不在了」。现在看得到但不能认领的人不出按钮；原下属范围内的照旧。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "上", email: "a@x", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 项目的卡点, 认领卡点 } from "@/lib/project/blocker";

let ids: Record<string, string> = {};
const 造人 = async (key: string, o: { 实?: string; 虚?: string } = {}) => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales", managerId: o.实 ? ids[o.实] : null, dottedManagerId: o.虚 ? ids[o.虚] : null } });
  ids[key] = u.id;
};
const 造卡点 = async (owner: string, code: string) => {
  const c = await prisma.customer.create({ data: { name: `客户${code}`, phone: `1380000${code}`, salesOwnerId: ids[owner] } });
  const p = await prisma.project.create({ data: { name: `项目${code}`, customerId: c.id, ownerId: ids[owner], creatorId: ids[owner] } });
  await prisma.entBlocker.create({
    data: { code: `BLK-${code}`, title: "t", projectId: p.id, customerId: c.id, phase: "线索", type: "中度卡点", impact: "短期不影响", obstacle: "x", description: "x", dueDays: 3, dueAt: new Date(0), creatorId: ids[owner] },
  });
  return { projectId: p.id, blockerId: (await prisma.entBlocker.findFirstOrThrow({ where: { projectId: p.id } })).id };
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  ids = {};
  await 造人("A");
  await 造人("B", { 实: "A" }); // 实线下属
  await 造人("C", { 虚: "B" }); // B 的虚线下属：A 的混合链
  mocks.user = { ...mocks.user, id: ids.A };
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("卡点按钮跟真入口同口径", () => {
  it("混合链（C）名下的卡点：A 看得到，但不出认领 / 完成按钮，直接调接口仍拒", async () => {
    const { projectId, blockerId } = await 造卡点("C", "01");
    const 们 = await 项目的卡点({ id: ids.A, role: "SALES" } as never, projectId);
    expect(们).toHaveLength(1);
    expect(们[0].能).toMatchObject({ 认领: false, 完成: false });
    expect(await 认领卡点({ id: ids.A, role: "SALES" } as never, blockerId)).toMatchObject({ ok: false });
    expect(await prisma.entBlockerClaim.count()).toBe(0);
  });
  it("原下属范围（实线下属 B）名下的卡点：照旧出认领按钮、能认领", async () => {
    const { projectId, blockerId } = await 造卡点("B", "02");
    const 们 = await 项目的卡点({ id: ids.A, role: "SALES" } as never, projectId);
    expect(们[0].能.认领).toBe(true);
    expect(await 认领卡点({ id: ids.A, role: "SALES" } as never, blockerId)).toMatchObject({ ok: true });
  });
});
