/** T-1752 交接甲：离职交接发起、确认带跨线确认（走真动作）。数据全是编的，不依赖今天 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "boss", email: "boss", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, requireAdmin: async () => mocks.user }));
vi.mock("@/lib/business", async (原) => { const m = await 原<typeof import("@/lib/business")>(); return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) }; });

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 交接客户, 交接人工指定 } from "@/app/(app)/projects/handover/actions";
import { 确认交接, 撤回交接 } from "@/app/(app)/customers/handover-actions";
import { 条线撤回转让 } from "@/app/(app)/customers/actions";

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

const 以 = (id: string, role = "SALES") => Object.assign(mocks.user, { id, role });
/** 带一个内贸项目，发起后由接手人确认；客户和项目都认成 新线 */
const 发起并确认 = async (新线: "内贸" | "外贸") => {
  const 项 = (await prisma.project.create({ data: { name: "项目甲", customerId: 客, ownerId: 走, creatorId: 走, bizLine: "内贸", phase: "商机", node: "痛点挖掘" } })).id;
  const 认 = (种: string, id: string) => ({ 种, id, 原负责人: 走, 原线: "内贸", 新线 });
  expect(await 发起(走, 客, 接, [认("客户", 客), 认("项目", 项)])).toMatchObject({ ok: true });
  const 单 = (await prisma.entHandover.findFirstOrThrow()).id;
  以(接);
  expect(await 确认交接(单)).toMatchObject({ ok: true });
  return { 项, 单 };
};
const 看 = async (项: string) => {
  const c = await prisma.customer.findUniqueOrThrow({ where: { id: 客 } });
  const p = await prisma.project.findUniqueOrThrow({ where: { id: 项 } });
  return [c.salesOwnerId, c.bizLine, p.ownerId, p.bizLine];
};
const 改线记录 = async () => (await prisma.auditLog.findMany({ where: { action: "assign", entity: "Customer" } }))
  .map((l) => JSON.parse(l.detail ?? "{}") as { salesOwnerId?: string; 改线?: { 新线: string }[]; 确认人?: string });

describe("接手人确认", () => {
  it("归接手人、标签改成确认的线，另记一条改线记录", async () => {
    const { 项 } = await 发起并确认("外贸");
    expect(await 看(项)).toEqual([接, "外贸", 接, "外贸"]);
    const 记 = await 改线记录();
    expect(记).toHaveLength(1);
    expect(记[0]).toMatchObject({ salesOwnerId: 接, 确认人: 接 });
    expect(记[0].改线?.map((x) => x.新线)).toEqual(["外贸", "外贸"]);
  });
  it("确认的线和接手人的不同：项目照样跟着走，不留在离职的人名下", async () => {
    const { 项 } = await 发起并确认("内贸");
    expect(await 看(项)).toEqual([接, "内贸", 接, "内贸"]);
  });
  it("确认完再撤回：交接撤回回已处理；离职成员恢复后条线总管理也撤不了；库里不变", async () => {
    const { 项, 单 } = await 发起并确认("外贸");
    const 总 = await 建人("zong", "director", "内贸");
    const 前 = [await 看(项), await prisma.auditLog.count()];
    以(总);
    expect(await 撤回交接(单)).toMatchObject({ ok: false, error: expect.stringMatching(/处理/) });
    await prisma.user.update({ where: { id: 走 }, data: { active: true } });
    expect(await 条线撤回转让(客, "转错了")).toEqual({ ok: false, error: "最近一次换负责人不是转让，没有可撤回的转让" });
    expect([await 看(项), await prisma.auditLog.count()]).toEqual(前);
  });
});

describe("人工放行交单条给另一条线", () => {
  /** 在职的人全被手拨「暂停」= 找不到别人，人工指定这条路才开 */
  beforeEach(async () => {
    mocks.user.role = "ADMIN"; // 上面接手人确认那组换过身份
    await prisma.entMember.update({ where: { userId: mocks.user.id }, data: { line: null } }); // 系统管理员 = 没设线的总管理
    await setSetting(规则.线索分配.key, true);
    await setSetting(自动分配不参与key, { [mocks.user.id]: "暂停", [接]: "暂停" });
    invalidateSettingsCache();
  });
  const 放行 = (确认?: Parameters<typeof 交接人工指定>[4]) => 交接人工指定(走, 接, { 客户: 客 }, "没别人可接", 确认);
  it("带了确认：放行，lineConfirm 写进单子", async () => {
    const 确认 = [{ 种: "客户" as const, id: 客, 原负责人: 走, 原线: "内贸", 新线: "外贸" as const }];
    expect(await 放行(确认)).toMatchObject({ ok: true });
    const h = await prisma.entHandover.findFirstOrThrow({ where: { toUserId: 接 } });
    expect(JSON.parse(h.lineConfirm ?? "null")).toEqual(确认);
  });
  it("没带：拒，话同交接客户，一行不写", async () => {
    const r = await 放行();
    expect(r.ok ? "" : r.error).toBe("还有 1 处要选业务线，没有发起");
    expect(await prisma.entHandover.count()).toBe(0);
  });
});
