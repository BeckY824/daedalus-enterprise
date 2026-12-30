/**
 * T-0444 ②：客户页「改接手人」下拉的候选人（服务端算好下发，点开才取）。T-1752 起整笔单两条线都列、各带线。
 * 转让（申请移交）和离职交接两种都按同一份范围算，并和 改接手人 真写时的跨线判定一致：不带确认改给别线的人，真改仍被拦。
 * 数据编造；不依赖日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, requireAdmin: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 改接手人 } from "@/app/(app)/customers/handover-actions";
import { 取改接手人候选 } from "@/app/(app)/customers/handover-pick-actions";

const 名: Record<string, string> = {};
let 号 = 0;
const 当 = (id: string, role = "SALES") => { mocks.user = { ...mocks.user, id, role, name: 名[id] ?? id }; };
const 建人 = async (email: string, bizRole: string, line: "内贸" | "外贸" | null, managerId: string | null = null, role = "SALES") => {
  const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole, managerId, line } });
  名[id] = email;
  return id;
};
const 建客户 = (salesOwnerId: string, bizLine: "内贸" | "外贸") => prisma.customer.create({ data: { name: `客户${++号}`, phone: `1390000${String(号).padStart(4, "0")}`, salesOwnerId, bizLine, followStatus: "待跟进" } });
const 建交接 = (d: { kind: "转让" | "离职"; from: string; to: string; by: string; way?: string; ids: string[] }) =>
  prisma.entHandover.create({ data: { kind: d.kind, fromUserId: d.from, toUserId: d.to, byUserId: d.by, way: d.way ?? null, customerIds: JSON.stringify(d.ids), counts: "{}" } });

let 总管理: string, 内甲: string, 内乙: string, 内丙: string, 外甲: string, 内管: string;
beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  号 = 0;
  总管理 = await 建人("boss", "director", null, null, "ADMIN");
  内管 = await 建人("mgr", "sales_mgr", "内贸");
  内甲 = await 建人("in-a", "sales", "内贸", 内管);
  内乙 = await 建人("in-b", "sales", "内贸", 内管);
  内丙 = await 建人("in-c", "sales", "内贸", 内管);
  外甲 = await 建人("out-a", "sales", "外贸");
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("转让（申请移交）的改接手人下拉", () => {
  it("内贸客户：两条线的人都列、带线；真改成外贸的人也被拦，改成内贸的成", async () => {
    const c = await 建客户(内甲, "内贸");
    const h = await 建交接({ kind: "转让", from: 内甲, to: 内乙, by: 内甲, ids: [c.id] });
    当(内甲);
    const r = await 取改接手人候选(h.id);
    expect(r).toMatchObject({ ok: true, 话: null });
    const 可选 = (r as { 可选: string[] }).可选;
    expect(可选).toEqual(expect.arrayContaining([内乙, 内丙]));
    expect(可选).toContain(外甲);
    expect(r).toMatchObject({ 线: { [内丙]: "内贸", [外甲]: "外贸" } });
    expect((await 改接手人(h.id, 外甲)).ok).toBe(false);
    expect((await 改接手人(h.id, 内丙)).ok).toBe(true);
  });
  it("外贸客户：别线的人也列；没有外贸的人时照列内贸的，不给话", async () => {
    const c = await 建客户(外甲, "外贸");
    const h = await 建交接({ kind: "转让", from: 外甲, to: 内乙, by: 外甲, ids: [c.id] });
    当(外甲);
    expect((await 取改接手人候选(h.id) as { 可选: string[] }).可选).toEqual(expect.arrayContaining([外甲, 内乙]));
    await prisma.entMember.update({ where: { userId: 外甲 }, data: { line: "内贸" } });
    const c2 = await 建客户(内甲, "外贸");
    const h2 = await 建交接({ kind: "转让", from: 内甲, to: 内乙, by: 内甲, ids: [c2.id] });
    当(内甲);
    const r2 = await 取改接手人候选(h2.id);
    expect(r2).toMatchObject({ ok: true, 话: null });
    expect((r2 as { 可选: string[] }).可选).toContain(内乙);
  });
  it("一笔里内贸、外贸都有：照列两条线的人，不给话", async () => {
    const a = await 建客户(内甲, "内贸");
    const b = await 建客户(内甲, "外贸");
    const h = await 建交接({ kind: "转让", from: 内甲, to: 内乙, by: 内甲, ids: [a.id, b.id] });
    当(内甲);
    const r = await 取改接手人候选(h.id);
    expect(r).toMatchObject({ ok: true, 话: null });
    expect((r as { 可选: string[] }).可选).toEqual(expect.arrayContaining([内乙, 外甲]));
  });
  it("不是发起的负责人本人、交接已处理的，不给名单", async () => {
    const c = await 建客户(内甲, "内贸");
    const h = await 建交接({ kind: "转让", from: 内甲, to: 内乙, by: 内甲, ids: [c.id] });
    当(内丙);
    expect(await 取改接手人候选(h.id)).toMatchObject({ ok: false });
    当(内甲);
    await prisma.entHandover.update({ where: { id: h.id }, data: { status: "已撤回" } });
    expect(await 取改接手人候选(h.id)).toMatchObject({ ok: false });
  });
});

describe("离职交接的改接手人下拉（口径：服务端现在真拦跨线，以它为准）", () => {
  it("交一位内贸客户：两条线都列；总管理也一样；不带确认改给别线的人仍被拦", async () => {
    const c = await 建客户(内甲, "内贸");
    await prisma.user.update({ where: { id: 内甲 }, data: { active: false } });
    const h = await 建交接({ kind: "离职", from: 内甲, to: 内乙, by: 内管, way: "客户", ids: [c.id] });
    for (const [谁, 角色] of [[内管, "SALES"], [总管理, "ADMIN"]] as const) {
      当(谁, 角色);
      const 可选 = (await 取改接手人候选(h.id) as { 可选: string[] }).可选;
      expect(可选, 名[谁]).toContain(内丙);
      expect(可选, 名[谁]).toContain(外甲);
    }
    当(内管);
    expect((await 改接手人(h.id, 外甲)).ok).toBe(false);
    expect((await 改接手人(h.id, 内丙)).ok).toBe(true);
  });
  it("全部交给：按名下客户算；没权限的人（别的销售）不给名单", async () => {
    await 建客户(内甲, "外贸");
    await prisma.user.update({ where: { id: 内甲 }, data: { active: false } });
    const h = await 建交接({ kind: "离职", from: 内甲, to: 内乙, by: 内管, way: "全部", ids: [] });
    当(内管);
    const 可选 = (await 取改接手人候选(h.id) as { 可选: string[] }).可选;
    expect(可选).toEqual(expect.arrayContaining([外甲, 内丙]));
    expect((await 改接手人(h.id, 内丙)).ok).toBe(false);
    expect((await 改接手人(h.id, 外甲)).ok).toBe(true);
    当(内丙);
    expect(await 取改接手人候选(h.id)).toMatchObject({ ok: false });
  });
});
