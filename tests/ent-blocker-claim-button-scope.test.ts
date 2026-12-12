/**
 * 1212A-12 审后修第 2 条：卡点的认领 / 完成按钮和真入口同口径。
 * 混合链上的人（B 的虚线下属 C）名下的卡点，上级 A 看得到（只改看），但认领 / 完成的真入口按原下属范围拦；
 * 按钮以前只看「能写」，看得到的人也出按钮、点了报「不在了」。现在看得到但不能认领的人不出按钮；原下属范围内的照旧。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "上", email: "a@x", role: "SALES", title: "", avatar: null }, 单条: 0, 批量: 0 }));
vi.mock("@/lib/project/pool-owner", async (原) => {
  const m = await 原<typeof import("@/lib/project/pool-owner")>();
  return {
    ...m,
    项目回避人: (...a: Parameters<typeof m.项目回避人>) => { mocks.单条++; return m.项目回避人(...a); },
    项目回避人们: (...a: Parameters<typeof m.项目回避人们>) => { mocks.批量++; return m.项目回避人们(...a); },
  };
});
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
  it("公海里的卡点：按钮判定查询数不随条数涨（回避人整批查，不逐条查）；可看全部的人不查回避人", async () => {
    const 造公海项目卡点们 = async (条数: number) => {
      const c = await prisma.customer.create({ data: { name: `客户公海${条数}`, phone: `1390000${String(条数).padStart(4, "0")}`, salesOwnerId: ids.B } });
      const p = await prisma.project.create({ data: { name: `项目公海${条数}`, customerId: c.id, ownerId: ids.B, creatorId: ids.A, pooledAt: new Date(), poolPrevOwnerId: ids.B } });
      for (let k = 0; k < 条数; k++) {
        await prisma.entBlocker.create({
          data: { code: `BLK-P${条数}-${k}`, title: "t", projectId: p.id, customerId: c.id, phase: "线索", type: "中度卡点", impact: "短期不影响", obstacle: "x", description: "x", dueDays: 3, dueAt: new Date(), creatorId: ids.A },
        });
      }
      return p.id;
    };
    const 数查询 = async (projectId: string, 谁 = ids.A) => {
      mocks.单条 = 0; mocks.批量 = 0;
      const 们 = await 项目的卡点({ id: 谁, role: "SALES" } as never, projectId);
      return { 条数: 们.length, 单条: mocks.单条, 批量: mocks.批量 };
    };
    const 小 = await 数查询(await 造公海项目卡点们(2));
    const 大 = await 数查询(await 造公海项目卡点们(20));
    expect(小.条数).toBe(2);
    expect(大.条数).toBe(20);
    // 回避人整批查一次：条数涨、查询数不涨，也不再逐条查
    expect(小).toMatchObject({ 单条: 0, 批量: 1 });
    expect(大).toMatchObject({ 单条: 0, 批量: 1 });
    // 可看全部的人（总管理）直接跳过，不查回避人
    await prisma.user.create({ data: { id: "bt_boss", email: "bt_boss@x", name: "boss", title: "", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: "bt_boss", bizRole: "director" } });
    const 全 = await 数查询(await 造公海项目卡点们(3), "bt_boss");
    expect(全.条数).toBe(3);
    expect(全).toMatchObject({ 单条: 0, 批量: 0 });
  });
});
