/** T-1752 接手人两边都做：发起之后点「确认」、改接手人都要能成，断言读库里的负责人。数据全是编的，不依赖今天 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "boss", email: "boss", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, requireAdmin: async () => mocks.user }));
vi.mock("@/lib/business", async (原) => { const m = await 原<typeof import("@/lib/business")>(); return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) }; });

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 交接客户, 交接项目, 交接全部 } from "@/app/(app)/projects/handover/actions";
import { 交接平均, 交接分线 } from "@/app/(app)/projects/handover/actions";
import { 确认交接, 改接手人 } from "@/app/(app)/customers/handover-actions";
import { 审核通过交接 } from "@/app/(app)/customers/handover-review-actions";
import { assignSalesOwner } from "@/app/(app)/customers/actions";
import { 客户跨线问题 } from "@/lib/enterprise/owner-same-line";
import { 查重领取候选们 } from "@/lib/enterprise/dedupe-claim";
import { 权限组织 } from "@/lib/enterprise/org";

type 线 = "内贸" | "外贸";
let 老板 = "", 走 = "", 内 = "", 外 = "", 双 = "", 内2 = "", 客 = "", 项 = "";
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

const 单 = async () => (await prisma.entHandover.findFirstOrThrow({ where: { status: "待确认" } })).id;
const 确认 = async () => { const id = await 单(); 以(双); return 确认交接(id); };
const 客主 = async () => (await prisma.customer.findUniqueOrThrow({ where: { id: 客 } })).salesOwnerId;
const 项主 = async () => (await prisma.project.findUniqueOrThrow({ where: { id: 项 } })).ownerId;
/** 在职内贸负责人自己发起移交：客户和项目先换到 TA 名下 */
const 自己转 = async (到: string) => {
  await prisma.customer.update({ where: { id: 客 }, data: { salesOwnerId: 内 } });
  await prisma.project.update({ where: { id: 项 }, data: { ownerId: 内 } });
  以(内);
  expect(await assignSalesOwner([客], 到, null, undefined, { 说明: "客户要求换人对接" })).toMatchObject({ ok: true });
  expect(await 客主()).toBe(内);
};
/** 负责人发起的先由直属上级审核，通过才到接手人手里 */
const 审过 = async (到: string) => {
  const id = (await prisma.entHandover.findFirstOrThrow({ where: { status: "待审核" } })).id;
  以(老板, "ADMIN");
  expect(await 审核通过交接(id, 到)).toMatchObject({ ok: true });
};

describe("接手人两边都做", () => {
  it("负责人发起的转让：确认成，客户和项目换人", async () => {
    await 自己转(双); await 审过(双);
    expect(await 确认()).toMatchObject({ ok: true });
    expect([await 客主(), await 项主()]).toEqual([双, 双]);
  });

  it.each([
    ["单条客户", () => 交接客户(走, 客, 双), true, true],
    ["单条项目", () => 交接项目(走, 项, 双), false, true],
    ["全部", () => 交接全部(走, 双), true, true],
    ["平均", () => 交接平均(走, [双]), true, true],
    ["分线", () => 交接分线(走, { 内贸: 双, 外贸: 外 }), true, true],
  ] as const)("离职交接%s：确认成", async (_, 发, 换客, 换项) => {
    expect(await 发()).toMatchObject({ ok: true });
    expect(await 确认()).toMatchObject({ ok: true });
    expect([await 客主(), await 项主()]).toEqual([换客 ? 双 : 走, 换项 ? 双 : 走]);
  });

  it.each([
    ["转让", async () => { await 自己转(内2); await 审过(内2); }, () => 内],
    ["离职单条", async () => { expect(await 交接客户(走, 客, 内2)).toMatchObject({ ok: true }); }, () => 老板],
    ["离职分线", async () => { expect(await 交接分线(走, { 内贸: 内2, 外贸: 外 })).toMatchObject({ ok: true }); }, () => 老板],
  ] as const)("%s改接手人：能改、能确认", async (_, 发, 改的人) => {
    内2 = await 建人("nei2", "sales", "内贸", true, 老板);
    await 发();
    const id = await 单();
    以(改的人(), 改的人() === 老板 ? "ADMIN" : "SALES");
    expect(await 改接手人(id, 双)).toMatchObject({ ok: true });
    if (改的人() !== 老板) await 审过(双); // 负责人自己换人的，上级要重新审
    expect(await 确认()).toMatchObject({ ok: true });
    expect(await 客主()).toBe(双);
  });

  it("连业务角色都没设：确认仍拒，话不变", async () => {
    await 自己转(双); await 审过(双);
    await prisma.entMember.update({ where: { userId: 双 }, data: { bizRole: "" } });
    const r = await 确认();
    expect(r).toMatchObject({ ok: false });
    expect(JSON.stringify(r)).toContain("该成员还没");
    expect(await 客主()).toBe(内);
  });

  it("发起后接手人被改成别线：仍拒", async () => {
    expect(await 交接客户(走, 客, 双)).toMatchObject({ ok: true });
    await prisma.entMember.update({ where: { userId: 双 }, data: { line: "外贸" } });
    expect(await 确认()).toMatchObject({ ok: false });
    expect(await 客主()).toBe(走);
  });

  it("发起后客户改成别线、单上没有确认过：仍拒", async () => {
    expect(await 交接客户(走, 客, 双)).toMatchObject({ ok: true });
    await prisma.customer.update({ where: { id: 客 }, data: { bizLine: "外贸" } });
    expect(await 确认()).toMatchObject({ ok: false });
    expect(await 客主()).toBe(走);
  });

  it("公海、市场指定、自己领用的那道判定不放开", async () => {
    expect(await 客户跨线问题(双, [客])).toContain("还没设业务线");
  });

  it.each(["内贸", "外贸", null])("查重领取自动挑人：客户线是 %s，都不挑两边都做的人", async (线) => {
    await prisma.entMember.update({ where: { userId: 双 }, data: { bothLines: true } });
    await prisma.customer.update({ where: { id: 客 }, data: { bizLine: 线 } });
    const { 人们 } = await 查重领取候选们((await 权限组织())!, 老板, 客, null, []);
    expect(人们.length).toBeGreaterThan(0);
    expect(人们).not.toContain(双);
  });
});
