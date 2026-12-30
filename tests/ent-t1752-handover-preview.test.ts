/** T-1752 离职交接的跨线预看（只读动作）：预看说要确认的几处，直接拿去发起要能成。数据全是编的，不依赖今天 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "boss", email: "boss", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, requireAdmin: async () => mocks.user }));
vi.mock("@/lib/business", async (原) => { const m = await 原<typeof import("@/lib/business")>(); return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) }; });

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 交接客户, 交接项目, 交接全部 } from "@/app/(app)/projects/handover/actions";
import { 交接跨线预看 } from "@/app/(app)/projects/handover/cross-line-preview";
import type { 线确认 } from "@/lib/enterprise/cross-line-confirm";

type 线 = "内贸" | "外贸";
let 老板 = "", 走 = "", 内 = "", 外 = "", 双 = "", 客 = "", 项 = "";
const 建人 = async (email: string, bizRole: string, line: 线 | null, active = true, managerId: string | null = null, role = "SALES") => {
  const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x", active } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole, line, managerId } });
  return id;
};
const 以 = (id: string, role = "SALES") => Object.assign(mocks.user, { id, role });
const 建项目 = async (ownerId: string, bizLine = "内贸") =>
  (await prisma.project.create({ data: { name: "项目甲", customerId: 客, ownerId, creatorId: ownerId, bizLine, phase: "商机", node: "痛点挖掘" } })).id;

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  老板 = await 建人("boss", "director", "内贸", true, null, "ADMIN");
  以(老板, "ADMIN");
  走 = await 建人("gone", "sales", "内贸", false, 老板);
  内 = await 建人("nei", "sales", "内贸", true, 老板);
  外 = await 建人("wai", "sales", "外贸", true, 老板);
  双 = await 建人("both", "sales", null, true, 老板);
  客 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13900000001", salesOwnerId: 走, bizLine: "内贸" } })).id;
  项 = await 建项目(走);
});
afterEach(() => { vi.unstubAllEnvs(); });

type 预 = Awaited<ReturnType<typeof 交接跨线预看>>;
/** 页面会交的确认：需确认各位的对象，逐个选一条线 */
const 照选 = (r: 预, 新线: 线): 线确认[] => r.位们.filter((x) => x.需确认).flatMap((x) => x.对象.map((o) => ({ ...o, 新线 })));
const 处 = (r: 预) => r.位们.filter((x) => x.需确认).flatMap((x) => x.对象.map((o) => `${o.种}:${o.名}`)).sort();

describe("预看和真发起一条不差", () => {
  it("交一位客户给另一条线：客户和跟着走的项目都要确认，照预看发起能成；预看不写库", async () => {
    const r = await 交接跨线预看(走, 外, { 客户: 客 });
    expect(r).toMatchObject({ 能发起: true, 拒: null, 位们: [{ 客户名: "客户甲", 需确认: true }] });
    expect(处(r)).toEqual(["客户:客户甲", "项目:项目甲"]);
    expect(await prisma.entHandover.count()).toBe(0);
    expect(await 交接客户(走, 客, 外, 照选(r, "外贸"))).toMatchObject({ ok: true });
  });

  it("交一个项目：只要确认这个项目，照预看发起能成", async () => {
    const r = await 交接跨线预看(走, 外, { 项目: 项 });
    expect(r).toMatchObject({ 能发起: true, 拒: null });
    expect(处(r)).toEqual(["项目:项目甲"]);
    expect(await 交接项目(走, 项, 外, 照选(r, "内贸"))).toMatchObject({ ok: true });
  });

  it("直属上级（不是系统管理员）：能发起", async () => {
    const 管 = await 建人("mgr", "sales_mgr", null);
    await prisma.entMember.update({ where: { userId: 走 }, data: { managerId: 管 } });
    以(管);
    const r = await 交接跨线预看(走, 外, { 客户: 客 });
    expect(r).toMatchObject({ 能发起: true, 拒: null });
    expect(await 交接客户(走, 客, 外, 照选(r, "外贸"))).toMatchObject({ ok: true });
  });

  it.each([["同线", () => 内], ["接手人两边都做", () => 双]])("%s：不用确认，不带确认发起能成", async (_, 到) => {
    for (const 对象 of [{ 客户: 客 }, { 项目: 项 }]) {
      const r = await 交接跨线预看(走, 到(), 对象);
      expect(r).toMatchObject({ 能发起: true, 拒: null });
      expect(处(r)).toEqual([]);
    }
    expect(await 交接客户(走, 客, 到())).toMatchObject({ ok: true });
  });
});

it("离职的人原来是市场：和发起时认的一样（停用的人按现在的判断要确认）", async () => {
  await prisma.entMember.update({ where: { userId: 走 }, data: { bizRole: "marketing_mgr" } });
  const r = await 交接跨线预看(走, 外, { 客户: 客 });
  expect(await 交接客户(走, 客, 外, 照选(r, "外贸"))).toMatchObject({ ok: true });
});

describe("不归这次交接的：回空，不露客户名", () => {
  const 空 = { 位们: [], 能发起: true, 拒: null };

  it("客户、项目不在离职的人名下", async () => {
    await prisma.customer.update({ where: { id: 客 }, data: { salesOwnerId: 内 } });
    await prisma.project.update({ where: { id: 项 }, data: { ownerId: 内 } });
    expect(await 交接跨线预看(走, 外, { 客户: 客 })).toEqual(空);
    expect(await 交接跨线预看(走, 外, { 项目: 项 })).toEqual(空);
  });

  it("客户在公海、项目进公海或已有结局", async () => {
    await prisma.customerPool.create({ data: { customerId: 客 } });
    await prisma.project.update({ where: { id: 项 }, data: { pooledAt: new Date(0) } });
    expect(await 交接跨线预看(走, 外, { 客户: 客 })).toEqual(空);
    expect(await 交接跨线预看(走, 外, { 项目: 项 })).toEqual(空);
    await prisma.project.update({ where: { id: 项 }, data: { pooledAt: null, result: "丢单" } });
    expect(await 交接跨线预看(走, 外, { 项目: 项 })).toEqual(空);
  });

  it("没选接手人、乱传对象", async () => {
    expect(await 交接跨线预看(走, "", { 客户: 客 })).toEqual(空);
    expect(await 交接跨线预看(走, 走, { 客户: 客 })).toEqual(空);
    expect(await 交接跨线预看(走, 外, null as never)).toEqual(空);
  });
});

it("进不了交接页的人、管不到这位离职同事的经理：拒", async () => {
  const 别的经理 = await 建人("other", "sales_mgr", null);
  for (const id of [内, 别的经理]) {
    以(id);
    await expect(交接跨线预看(走, 外, { 客户: 客 })).rejects.toThrow("FORBIDDEN");
    await expect(交接跨线预看(走, 外, { 项目: 项 })).rejects.toThrow("FORBIDDEN");
  }
});

describe("全部交给：整批预看给的几处直接拿去发起要能成", () => {
  it("不带筛选：每位客户和随客户走的项目都列", async () => {
    await prisma.customer.create({ data: { name: "客户乙", phone: "13900000002", salesOwnerId: 走, bizLine: "内贸" } });
    const r = await 交接跨线预看(走, 外, { 全部: true });
    expect(r).toMatchObject({ 能发起: true, 拒: null });
    expect(处(r)).toEqual(["客户:客户乙", "客户:客户甲", "项目:项目甲"].sort());
    expect(await prisma.entHandover.count()).toBe(0);
    expect(await 交接全部(走, 外, undefined, 照选(r, "外贸"))).toMatchObject({ ok: true });
  });

  it("带筛选：只列筛中的，已在别的待确认交接里的不列", async () => {
    await prisma.customer.update({ where: { id: 客 }, data: { addrProvince: "甲省" } });
    const 建 = async (name: string, phone: string, addrProvince: string) => (await prisma.customer.create({ data: { name, phone, addrProvince, salesOwnerId: 走, bizLine: "内贸" } })).id;
    const 等着的 = await 建("客户乙", "13900000002", "甲省");
    await 建("客户丙", "13900000003", "乙省");
    expect(await 交接客户(走, 等着的, 内)).toMatchObject({ ok: true });
    const r = await 交接跨线预看(走, 外, { 全部: true, 筛: { 省: ["甲省"] } });
    expect(处(r)).toEqual(["客户:客户甲", "项目:项目甲"]);
    expect(await 交接全部(走, 外, { 省: ["甲省"] }, 照选(r, "外贸"))).toMatchObject({ ok: true });
  });
});
