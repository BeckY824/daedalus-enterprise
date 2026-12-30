/** T-1752 服务端第 3 轮审查：选过业务线的单不能换人；人工指定「全部」带上确认；带筛选的「全部交给」给两边都做的人发得出、确认得了。数据全是编的 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "boss", email: "boss", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, requireAdmin: async () => mocks.user }));
vi.mock("@/lib/business", async (原) => { const m = await 原<typeof import("@/lib/business")>(); return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) }; });

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 交接客户, 交接全部, 交接人工指定 } from "@/app/(app)/projects/handover/actions";
import { 确认交接, 改接手人 } from "@/app/(app)/customers/handover-actions";
import { 交接跨线预看 } from "@/app/(app)/projects/handover/cross-line-preview";
import { 选过线不能换话 } from "@/lib/enterprise/handover-line-chosen";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 规则 } from "@/lib/enterprise/rules";

type 线 = "内贸" | "外贸";
let 老板 = "", 走 = "", 内 = "", 内2 = "", 外 = "", 双 = "", 客 = "", 项 = "";
const 建人 = async (email: string, bizRole: string, line: 线 | null, active = true, managerId: string | null = null, role = "SALES") => {
  const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x", active } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole, line, managerId } });
  return id;
};
const 以 = (id: string, role = "SALES") => Object.assign(mocks.user, { id, role });

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  老板 = await 建人("boss", "director", null, true, null, "ADMIN");
  以(老板, "ADMIN");
  走 = await 建人("gone", "sales", "内贸", false, 老板);
  内 = await 建人("nei", "sales", "内贸", true, 老板);
  内2 = await 建人("nei2", "sales", "内贸", true, 老板);
  外 = await 建人("wai", "sales", "外贸", true, 老板);
  双 = await 建人("both", "sales", null, true, 老板);
  客 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13900000001", salesOwnerId: 走, bizLine: "内贸" } })).id;
  项 = (await prisma.project.create({ data: { name: "项目甲", customerId: 客, ownerId: 走, creatorId: 走, bizLine: "外贸", phase: "商机", node: "痛点挖掘" } })).id;
});
afterEach(() => { vi.unstubAllEnvs(); });

const 单们 = () => prisma.entHandover.findMany({ where: { status: "待确认" } });
const 现状 = async () => {
  const c = await prisma.customer.findUniqueOrThrow({ where: { id: 客 } }), p = await prisma.project.findUniqueOrThrow({ where: { id: 项 } });
  return { 客主: c.salesOwnerId, 客线: c.bizLine, 项主: p.ownerId, 项线: p.bizLine };
};
/** 照预看列出来的每一处都选同一条线 */
const 都选 = async (to: string, 对象: Parameters<typeof 交接跨线预看>[2], 新线: 线) =>
  (await 交接跨线预看(走, to, 对象)).位们.filter((x) => x.需确认).flatMap((x) => x.对象.map((o) => ({ 种: o.种, id: o.id, 原负责人: o.原负责人, 原线: o.原线, 新线 })));

describe("选过业务线的离职单不能换接手人", () => {
  it("拒，单子一行不变；撤回那条路不受影响", async () => {
    expect(await 交接客户(走, 客, 外, await 都选(外, { 客户: 客 }, "外贸"))).toMatchObject({ ok: true });
    const [前] = await 单们();
    expect(JSON.parse(前.lineConfirm!)).toHaveLength(2);
    expect(await 改接手人(前.id, 内)).toEqual({ ok: false, error: 选过线不能换话 });
    expect(await 单们()).toEqual([前]);
  });

  it("没选过的照旧能改", async () => {
    await prisma.project.update({ where: { id: 项 }, data: { bizLine: "内贸" } });
    expect(await 交接客户(走, 客, 内)).toMatchObject({ ok: true });
    const [单] = await 单们();
    expect(单.lineConfirm).toBeNull();
    expect(await 改接手人(单.id, 内2)).toMatchObject({ ok: true });
    expect((await 单们())[0].toUserId).toBe(内2);
  });
});

describe("人工指定「全部」带业务线确认", () => {
  const 全停 = async () => {
    await setSetting(规则.线索分配.key, true);
    await setSetting(自动分配不参与key, Object.fromEntries([老板, 内, 内2, 外, 双].map((i) => [i, "暂停"])));
    invalidateSettingsCache();
  };
  it("带齐：单上记着，确认后线和负责人都变", async () => {
    await 全停();
    const 确认 = await 都选(外, { 全部: true }, "外贸");
    expect(await 交接人工指定(走, 外, { 全部: true }, "全员暂停期间业务不能断", 确认)).toMatchObject({ ok: true });
    const [单] = await 单们();
    expect(JSON.parse(单.lineConfirm ?? "[]")).toHaveLength(确认.length);
    以(外);
    expect(await 确认交接(单.id)).toMatchObject({ ok: true });
    expect(await 现状()).toEqual({ 客主: 外, 客线: "外贸", 项主: 外, 项线: "外贸" });
  });
  it("不带：拒，不建单", async () => {
    await 全停();
    expect(await 交接人工指定(走, 外, { 全部: true }, "全员暂停期间业务不能断")).toMatchObject({ ok: false });
    expect(await 单们()).toEqual([]);
  });
});

describe("带筛选的「全部交给」交给两边都做的人", () => {
  it.each(["内贸", "外贸"] as const)("客户都是%s：发起和确认都成，线不变", async (线) => {
    await prisma.customer.update({ where: { id: 客 }, data: { bizLine: 线 } });
    await prisma.project.update({ where: { id: 项 }, data: { bizLine: 线 } });
    const 筛 = { 业务线: 线 };
    expect(await 交接跨线预看(走, 双, { 全部: true, 筛 })).toMatchObject({ 能发起: true });
    expect(await 交接全部(走, 双, 筛)).toMatchObject({ ok: true });
    const [单] = await 单们();
    以(双);
    expect(await 确认交接(单.id)).toMatchObject({ ok: true });
    expect(await 现状()).toEqual({ 客主: 双, 客线: 线, 项主: 双, 项线: 线 });
  });
});
