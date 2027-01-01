/**
 * 1212A-70f 第二轮审后修（服务端）：每条都从页面调的那个服务端动作进，不直接调里层函数。
 *  1 平均移交（交接平均）按实际交的那批判线；2 筛选名单的「业务线」一项（交接平均 / 交接全部）；
 *  3 自动分配：项目没标线用客户标签、两个标签相反 = 挑不到并标待分配；
 *  4 别线项目留给原负责人，挂着它的待办和计划也留下（转让、离职交接）；
 *  5 公海项目分配、重复咨询沉睡自动分出去：客户会跟着换负责人的要同线；
 *  7 离职交接留下的别线项目：回执 / 发起前提示都说清；8 回收站恢复项目：别线不跟客户走；
 *  存量跨线客户的日常编辑不拦。
 * 数据全是编的，不依赖真实今天。
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { assignSalesOwner, patchCustomer } from "@/app/(app)/customers/actions";
import { 确认交接 } from "@/app/(app)/customers/handover-actions";
import { 自动分配线索, 重复咨询收回后分配 } from "@/app/(app)/leads/assign-actions";
import { 分配公海项目 } from "@/app/(app)/pool/actions";
import { 交接平均, 交接全部, 交接客户 } from "@/app/(app)/projects/handover/actions";
import { 恢复回收站 } from "@/app/(app)/settings/trash-actions";
import { 自动分配不参与key, 不设配额key } from "@/lib/enterprise/lead-assign";
import { 留别线话, 标签相反话 } from "@/lib/enterprise/owner-same-line-core";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { 客户跨线问题 } from "@/lib/enterprise/owner-same-line";
import { 缺确认话 } from "@/lib/enterprise/cross-line-confirm";
import { 重复咨询转令牌 } from "@/lib/enterprise/scheduled-assign-token";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 系统: 人, 市场: 人, 内甲: 人, 内乙: 人, 外丙: 人, 离职: 人, 占位: 人;
const 造人 = async (key: string, role: string, bizRole: string, line: string | null, extra: { managerId?: string; active?: boolean } = {}): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x", ...(extra.active === false ? { active: false } : {}) } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line, ...(extra.managerId ? { managerId: extra.managerId } : {}) } });
  return { id: u.id, name: key, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };
let 号 = 0;
const 客户 = async (owner: string, bizLine: string | null, 省 = "浙江省", 国 = "中国") =>
  (await prisma.customer.create({ data: { name: `客户${++号}`, phone: `139${String(号).padStart(8, "0")}`, salesOwnerId: owner, bizLine, addrCountry: 国, addrProvince: 省 } })).id;
const 项目 = async (customerId: string, ownerId: string, bizLine: string | null, extra: Record<string, unknown> = {}) =>
  (await prisma.project.create({ data: { name: `项目${++号}`, customerId, ownerId, creatorId: ownerId, bizLine, phase: "商机", node: "痛点挖掘", ...extra } })).id;
const 线索项目 = (c: string, owner: string, bizLine: string | null, extra: Record<string, unknown> = {}) => 项目(c, owner, bizLine, { phase: "线索", node: "潜客培育", ...extra });

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  号 = 0;
  系统 = await 造人("sys", "ADMIN", "director", null);
  市场 = await 造人("mkt", "SALES", "marketing_mgr", null);
  内甲 = await 造人("n1", "SALES", "sales", "内贸", { managerId: 系统.id });
  内乙 = await 造人("n2", "SALES", "sales", "内贸", { managerId: 系统.id });
  外丙 = await 造人("w1", "SALES", "sales", "外贸", { managerId: 系统.id });
  占位 = { ...(await 造人("nobody", "SALES", "sales", null)), email: 无负责人占位邮箱 };
  await prisma.user.update({ where: { id: 占位.id }, data: { email: 无负责人占位邮箱, active: false } });
  离职 = await 造人("leaver", "SALES", "sales", "内贸", { active: false, managerId: 系统.id });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(规则.线索分配.key, true);
  await setSetting(不设配额key, true);
  await setSetting(自动分配不参与key, { [系统.id]: "禁止" });
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });

describe("1 平均移交：按实际交的那批判线（从 交接平均 进）", () => {
  it("离职者两条线都有，已把外贸那位单独指定（排除）：这批只有内贸 = 能平均给两位内贸的人（原来按名下全部判，被拦）", async () => {
    await 客户(离职.id, "内贸");
    await 客户(离职.id, "内贸");
    const w = await 客户(离职.id, "外贸");
    const r = await 以(系统, () => 交接平均(离职.id, [内甲.id, 内乙.id], [w]));
    expect(r).toMatchObject({ ok: true });
    expect(await prisma.entHandover.count({ where: { kind: "离职", fromUserId: 离职.id } })).toBe(2);
  });
  it("没排除：这批两条线，没选业务线一笔都不发；选好以后能发起", async () => {
    await 客户(离职.id, "内贸");
    await 客户(离职.id, "内贸");
    const w = await 客户(离职.id, "外贸");
    const a = (await prisma.customer.findMany({ where: { id: { not: w } } })).map((x) => x.id);
    const 分法 = [{ 接手人: 内甲.id, 客户: [a[0], w] }, { 接手人: 内乙.id, 客户: [a[1]] }];
    const r = await 以(系统, () => 交接平均(离职.id, [内甲.id, 内乙.id], [], undefined, undefined, 分法));
    expect(r).toEqual({ ok: false, error: "还有 1 处要选业务线，没有发起" });
    expect(await prisma.entHandover.count()).toBe(0);
    const 确认 = [{ 种: "客户" as const, id: w, 原负责人: 离职.id, 原线: "外贸", 新线: "内贸" as const }];
    expect(await 以(系统, () => 交接平均(离职.id, [内甲.id, 内乙.id], [], undefined, 确认, 分法))).toMatchObject({ ok: true });
    expect(await prisma.entHandover.count()).toBe(2);
  });
  it("这批只有内贸，接手人里混了一位外贸：没选业务线不发起；选好以后能发起", async () => {
    const a = await 客户(离职.id, "内贸");
    const b = await 客户(离职.id, "内贸");
    const 分法 = [{ 接手人: 内甲.id, 客户: [a] }, { 接手人: 外丙.id, 客户: [b] }];
    const r = await 以(系统, () => 交接平均(离职.id, [内甲.id, 外丙.id], [], undefined, undefined, 分法));
    expect(r).toEqual({ ok: false, error: "还有 1 处要选业务线，没有发起" });
    expect(await prisma.entHandover.count()).toBe(0);
    const 确认 = [{ 种: "客户" as const, id: b, 原负责人: 离职.id, 原线: "内贸", 新线: "外贸" as const }];
    expect(await 以(系统, () => 交接平均(离职.id, [内甲.id, 外丙.id], [], undefined, 确认, 分法))).toMatchObject({ ok: true });
    expect(await prisma.entHandover.count()).toBe(2);
  });
});

describe("2 筛选名单加「业务线」（交接平均 / 交接全部）", () => {
  it("平均移交筛业务线 = 内贸：只交内贸的，外贸那位不动，不用手工排除", async () => {
    await 客户(离职.id, "内贸");
    await 客户(离职.id, "内贸");
    const w = await 客户(离职.id, "外贸");
    const r = await 以(系统, () => 交接平均(离职.id, [内甲.id, 内乙.id], [], { 业务线: "内贸" } as never));
    expect(r).toMatchObject({ ok: true });
    const 交了 = (await prisma.entHandover.findMany({ where: { fromUserId: 离职.id } })).flatMap((h) => JSON.parse(h.customerIds) as string[]);
    expect(交了).toHaveLength(2);
    expect(交了).not.toContain(w);
  });
  it("全部交给筛业务线 = 外贸：交给外贸的人成功，只交筛出的；交给内贸的人被拒", async () => {
    await 客户(离职.id, "内贸");
    const w = await 客户(离职.id, "外贸");
    const 拒 = await 以(系统, () => 交接全部(离职.id, 内甲.id, { 业务线: "外贸" } as never));
    expect(拒.ok).toBe(false);
    const r = await 以(系统, () => 交接全部(离职.id, 外丙.id, { 业务线: "外贸" } as never));
    expect(r).toMatchObject({ ok: true });
    const h = await prisma.entHandover.findFirst({ where: { fromUserId: 离职.id } });
    expect(JSON.parse(h!.customerIds)).toEqual([w]);
  });
  it("业务线 = 未标：只交判不出线的（暂不分配、没地址、离职人没设线；T-1733 起有地址或离职人有线就判得出）", async () => {
    await prisma.entMember.update({ where: { userId: 离职.id }, data: { line: null } });
    const 未 = await 客户(离职.id, "暂不分配", "", "");
    await 客户(离职.id, "内贸");
    const r = await 以(系统, () => 交接全部(离职.id, 内甲.id, { 业务线: "未标" } as never));
    expect(r).toMatchObject({ ok: true });
    expect(JSON.parse((await prisma.entHandover.findFirst({ where: { fromUserId: 离职.id } }))!.customerIds)).toEqual([未]);
  });
});

describe("3 自动分配：项目没标线用客户标签；两个标签相反 = 挑不到", () => {
  it("客户标外贸、项目没标、地址在大陆：市场发起，分给外贸的人", async () => {
    const c = await 客户(市场.id, "外贸");
    const p = await 线索项目(c, 市场.id, null, { awaitAssignAt: new Date(0), assignMode: "暂不分配" });
    const r = await 以(市场, () => 自动分配线索(p, { 项目: true, 原负责人: 市场.id }));
    expect(r).toMatchObject({ ok: true, toUserId: 外丙.id });
  });
  it("客户标外贸、项目没标：总管理（不按区域那一支）发起，也分给外贸的人", async () => {
    await setSetting(自动分配不参与key, { [市场.id]: "禁止" });
    invalidateSettingsCache();
    const c = await 客户(内甲.id, "外贸");
    const p = await 线索项目(c, 内甲.id, null, { awaitAssignAt: new Date(0), assignMode: "暂不分配" });
    const r = await 以(系统, () => 自动分配线索(p, { 项目: true, 原负责人: 内甲.id }));
    expect(r).toMatchObject({ ok: true, toUserId: 外丙.id });
  });
  it("项目内贸、客户外贸（相反）：挑不到，留待分配、写明原因、项目不丢；还没待分配的当场标上", async () => {
    const c = await 客户(市场.id, "外贸");
    const p = await 线索项目(c, 市场.id, "内贸");
    const r = await 以(市场, () => 自动分配线索(p, { 项目: true, 原负责人: 市场.id }));
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toContain("两边对不上");
    const 后 = await prisma.project.findUnique({ where: { id: p } });
    expect(后?.ownerId).toBe(市场.id);
    expect(后?.awaitAssignAt).not.toBeNull();
  });
  it("客户标外贸、项目没标，外贸那条线没人可接：留待分配并写明原因", async () => {
    await setSetting(自动分配不参与key, { [系统.id]: "禁止", [内乙.id]: "禁止", [外丙.id]: "禁止" });
    invalidateSettingsCache();
    const c = await 客户(市场.id, "外贸");
    const p = await 线索项目(c, 市场.id, null);
    const r = await 以(市场, () => 自动分配线索(p, { 项目: true, 原负责人: 市场.id }));
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toContain("待分配");
    expect((await prisma.project.findUnique({ where: { id: p } }))?.ownerId).toBe(市场.id);
    expect(标签相反话("外贸")).toContain("标的是外贸");
  });
});

describe("4 留给原负责人的别线项目：挂着它的待办和跟进计划也留下", () => {
  const 造活 = async (c: string, owner: string, 内: string, 外: string) => {
    const 外项目 = (await prisma.project.findFirstOrThrow({ where: { id: 外 } })).name;
    const 内项目 = (await prisma.project.findFirstOrThrow({ where: { id: 内 } })).name;
    const t1 = await prisma.task.create({ data: { title: `跟进「${外项目}」报价`, customerId: c, ownerId: owner } });
    const t2 = await prisma.task.create({ data: { title: `跟进「${内项目}」合同`, customerId: c, ownerId: owner } });
    const t3 = await prisma.task.create({ data: { title: "没挂项目的待办", customerId: c, ownerId: owner } });
    const f1 = await prisma.followPlan.create({ data: { subject: "挂外贸项目的计划", customerId: c, ownerId: owner, projectId: 外, plannedAt: new Date(0) } });
    const f2 = await prisma.followPlan.create({ data: { subject: "售后回访外贸项目", customerId: c, ownerId: owner, afterSaleProjectId: 外, plannedAt: new Date(0) } });
    const f3 = await prisma.followPlan.create({ data: { subject: "挂内贸项目的计划", customerId: c, ownerId: owner, projectId: 内, plannedAt: new Date(0) } });
    const f4 = await prisma.followPlan.create({ data: { subject: "没挂项目的计划", customerId: c, ownerId: owner, plannedAt: new Date(0) } });
    return { t1, t2, t3, f1, f2, f3, f4 };
  };
  const 谁的 = async (活: Awaited<ReturnType<typeof 造活>>) => ({
    t1: (await prisma.task.findUnique({ where: { id: 活.t1.id } }))?.ownerId, t2: (await prisma.task.findUnique({ where: { id: 活.t2.id } }))?.ownerId, t3: (await prisma.task.findUnique({ where: { id: 活.t3.id } }))?.ownerId,
    f1: (await prisma.followPlan.findUnique({ where: { id: 活.f1.id } }))?.ownerId, f2: (await prisma.followPlan.findUnique({ where: { id: 活.f2.id } }))?.ownerId,
    f3: (await prisma.followPlan.findUnique({ where: { id: 活.f3.id } }))?.ownerId, f4: (await prisma.followPlan.findUnique({ where: { id: 活.f4.id } }))?.ownerId,
  });
  it("转让（assignSalesOwner）：带外贸项目要确认业务线；不带确认一行不写，带了项目连同待办、计划跟着走", async () => {
    const c = await 客户(内甲.id, "内贸");
    const 内 = await 项目(c, 内甲.id, "内贸");
    const 外 = await 项目(c, 内甲.id, "外贸");
    const 活 = await 造活(c, 内甲.id, 内, 外);
    const 原 = await 谁的(活);
    const 拒 = await 以(系统, () => assignSalesOwner([c], 内乙.id, null, undefined, { 说明: "摘要" }));
    expect(拒).toEqual({ ok: false, error: 缺确认话 });
    expect((await prisma.customer.findUnique({ where: { id: c } }))?.salesOwnerId).toBe(内甲.id);
    expect(await 谁的(活)).toEqual(原);
    const 确认 = [
      { 种: "客户" as const, id: c, 原负责人: 内甲.id, 原线: "内贸", 新线: "内贸" as const },
      { 种: "项目" as const, id: 内, 原负责人: 内甲.id, 原线: "内贸", 新线: "内贸" as const },
      { 种: "项目" as const, id: 外, 原负责人: 内甲.id, 原线: "外贸", 新线: "外贸" as const },
    ];
    const r = await 以(系统, () => assignSalesOwner([c], 内乙.id, null, undefined, { 说明: "摘要", 确认 }));
    expect(r.ok).toBe(true);
    expect(await 谁的(活)).toEqual({ t1: 内乙.id, t2: 内乙.id, t3: 内乙.id, f1: 内乙.id, f2: 内乙.id, f3: 内乙.id, f4: 内乙.id });
    expect((await prisma.project.findUnique({ where: { id: 外 } }))?.ownerId).toBe(内乙.id);
  });
  it("离职交接（交接客户 → 接手人确认交接）：不选业务线不发起；选好后别线项目连同待办、计划跟着走", async () => {
    const c = await 客户(离职.id, "内贸");
    const 内 = await 项目(c, 离职.id, "内贸");
    const 外 = await 项目(c, 离职.id, "外贸");
    const 活 = await 造活(c, 离职.id, 内, 外);
    const 原 = await 谁的(活);
    const 拒 = await 以(系统, () => 交接客户(离职.id, c, 内乙.id));
    expect(拒).toEqual({ ok: false, error: "还有 3 处要选业务线，没有发起" });
    expect(await prisma.entHandover.count()).toBe(0);
    expect(await 谁的(活)).toEqual(原);
    const 确认 = [
      { 种: "客户" as const, id: c, 原负责人: 离职.id, 原线: "内贸", 新线: "内贸" as const },
      { 种: "项目" as const, id: 内, 原负责人: 离职.id, 原线: "内贸", 新线: "内贸" as const },
      { 种: "项目" as const, id: 外, 原负责人: 离职.id, 原线: "外贸", 新线: "外贸" as const },
    ];
    const 发 = await 以(系统, () => 交接客户(离职.id, c, 内乙.id, 确认));
    expect(发.ok).toBe(true);
    expect((发 as { message: string }).message).not.toContain("别线项目留在原负责人名下");
    const h = await prisma.entHandover.findFirstOrThrow({ where: { fromUserId: 离职.id } });
    const 确 = await 以(内乙, () => 确认交接(h.id));
    expect(确.ok).toBe(true);
    expect((确 as { 说?: string }).说 ?? "").not.toContain(留别线话(1));
    expect(await 谁的(活)).toEqual({ t1: 内乙.id, t2: 内乙.id, t3: 内乙.id, f1: 内乙.id, f2: 内乙.id, f3: 内乙.id, f4: 内乙.id });
    expect((await prisma.project.findUnique({ where: { id: 外 } }))?.ownerId).toBe(内乙.id);
  });
});

describe("5 带客户去别线负责人名下的两个入口", () => {
  it("a 公海项目分配（分配公海项目）：项目同线、客户（在客户公海里整包跟着走）是别线 → 这一条不分并写原因", async () => {
    const c = await 客户(占位.id, "外贸");
    await prisma.customerPool.create({ data: { customerId: c } });
    const p = await 线索项目(c, "", "内贸", { pooledAt: new Date(0) });
    const r = await 以(系统, () => 分配公海项目([p], 内甲.id));
    expect(r.ok).toBe(true);
    expect((r as { 没分到: { id: string; 原因: string }[] }).没分到).toEqual([{ id: p, 原因: expect.stringContaining("外贸线") }]);
    expect((await prisma.project.findUnique({ where: { id: p } }))?.pooledAt).not.toBeNull();
    expect(await prisma.customerPool.count({ where: { customerId: c } })).toBe(1);
  });
  it("a 同线的照分（对照）", async () => {
    const c = await 客户(占位.id, "内贸");
    await prisma.customerPool.create({ data: { customerId: c } });
    const p = await 线索项目(c, "", "内贸", { pooledAt: new Date(0) });
    const r = await 以(系统, () => 分配公海项目([p], 内甲.id));
    expect((r as { 分到: string[] }).分到).toEqual([p]);
  });
  it("b 重复咨询沉睡后自动分出去：客户线（公海前负责人是外贸）对不上流转线（内贸）的候选 = 没分，客户和项目留在公海", async () => {
    await setSetting(自动分配不参与key, { [系统.id]: "禁止" });
    invalidateSettingsCache();
    const c = await 客户(占位.id, null);
    await prisma.customerPool.create({ data: { customerId: c } });
    await prisma.customerOwnerLog.create({ data: { customerId: c, userId: 系统.id, fromOwnerId: 外丙.id, toOwnerId: null, kind: "pool-release" } });
    const p = await 线索项目(c, "", null, { pooledAt: new Date(0), flowLine: "内贸" });
    const r = await 以(系统, () => 重复咨询收回后分配(重复咨询转令牌, mocks.user as never, p, 内甲.id, "附", false, []));
    expect(r.ok).toBe(false);
    expect((await prisma.project.findUnique({ where: { id: p } }))?.pooledAt).not.toBeNull();
    expect(await prisma.customerPool.count({ where: { customerId: c } })).toBe(1);
  });
});

describe("8 回收站恢复项目：别线不跟客户走", () => {
  const 删 = (id: string) => prisma.project.update({ where: { id }, data: { deletedAt: new Date(0) } });
  it("项目外贸、客户现负责人内贸：照旧恢复，负责人保留原来那位（外贸的人）", async () => {
    const c = await 客户(内乙.id, "内贸");
    const p = await 项目(c, 外丙.id, "外贸");
    await 删(p);
    const r = await 以(系统, () => 恢复回收站("Project", p));
    expect(r.ok).toBe(true);
    const 后 = await prisma.project.findUnique({ where: { id: p } });
    expect(后?.deletedAt).toBeNull();
    expect(后?.ownerId).toBe(外丙.id);
  });
  it("同线、原负责人在职：仍归原负责人，不跟客户走（对照，T-1437）", async () => {
    const c = await 客户(内乙.id, "内贸");
    const p = await 项目(c, 内甲.id, "内贸");
    await 删(p);
    await 以(系统, () => 恢复回收站("Project", p));
    expect((await prisma.project.findUnique({ where: { id: p } }))?.ownerId).toBe(内甲.id);
  });
  it("客户现负责人勾了两边都做、项目是别的线、原负责人已停用：恢复后项目跟客户现负责人（T-1755）", async () => {
    await prisma.entMember.update({ where: { userId: 内乙.id }, data: { line: null, bothLines: true } });
    忘掉企业版范围();
    const c = await 客户(内乙.id, "内贸");
    const p = await 项目(c, 离职.id, "外贸");
    await 删(p);
    const r = await 以(系统, () => 恢复回收站("Project", p));
    expect(r.ok).toBe(true);
    expect((await prisma.project.findUnique({ where: { id: p } }))?.ownerId).toBe(内乙.id);
  });
  it("原负责人已停用 + 别线 + 线索阶段：进待分配，原因写在返回里", async () => {
    const c = await 客户(内乙.id, "内贸");
    const p = await 线索项目(c, 离职.id, "外贸");
    await 删(p);
    const r = await 以(系统, () => 恢复回收站("Project", p));
    expect(r).toMatchObject({ ok: true, 说明: expect.stringContaining("待分配") });
    const 后 = await prisma.project.findUnique({ where: { id: p } });
    expect(后?.ownerId).toBe(离职.id);
    expect(后?.awaitAssignAt).not.toBeNull();
  });
});

describe("批量转让混着两条线：提示点名第一位、说还有几位、说清整批没有分", () => {
  it("assignSalesOwner：一位同线、两位别线、没带确认 = 整批不动；点名第一位别线客户、另有几位的话仍由 客户跨线问题 给", async () => {
    const a = await 客户(内甲.id, "内贸");
    const b = await 客户(内甲.id, "外贸");
    const c = await 客户(内甲.id, "外贸");
    const r = await 以(系统, () => assignSalesOwner([a, b, c], 内乙.id, null, undefined, { 说明: "摘要" }));
    // T-1752：上级跨线转先要确认业务线
    expect(r).toEqual({ ok: false, error: 缺确认话 });
    const 话 = (await 以(系统, () => 客户跨线问题(内乙.id, [a, b, c]))) ?? "";
    const 名 = (await prisma.customer.findMany({ where: { id: { in: [b, c] } }, select: { name: true } })).map((x) => x.name);
    expect(名.some((n) => 话.includes(`「${n}」`))).toBe(true);
    expect(话).toContain("另有 1 位也不是同一条线");
    expect(话).toContain("整批没有分配");
    expect(话).not.toContain(`「${(await prisma.customer.findUniqueOrThrow({ where: { id: a } })).name}」`);
    expect(await prisma.customer.count({ where: { salesOwnerId: 内甲.id } })).toBe(3);
  });
});

describe("存量跨线客户：日常编辑、保存没改负责人的表单不拦", () => {
  it("内贸客户落在外贸负责人名下（存量）：负责人改备注、就地「改成」同一位负责人都照常成功", async () => {
    const c = await 客户(外丙.id, "内贸");
    const 改 = await 以(外丙, () => patchCustomer(c, "remark", "日常备注"));
    expect(改).toMatchObject({ ok: true });
    const 同 = await 以(系统, () => patchCustomer(c, "salesOwnerId", 外丙.id));
    expect(同).toMatchObject({ ok: true });
  });
});

describe("拦话里点了名的客户，名字带号码时按看的人打码（T-1343）", () => {
  it("教练看到打过码的；系统管理员看到原样；名字没号码的不变", async () => {
    const 教练 = await 造人("coach", "SALES", "coach", null);
    const 带号 = await 客户(内甲.id, "内贸"), 没号 = await 客户(内甲.id, "内贸");
    await prisma.customer.update({ where: { id: 带号 }, data: { name: "编造公司13900001234" } });
    const 话 = (u: 人, id: string) => 以(u, () => 客户跨线问题(外丙.id, [id]));
    expect(await 话(系统, 带号)).toContain("编造公司13900001234");
    const 教练的 = await 话(教练, 带号);
    expect(教练的).toContain("编造公司");
    expect(教练的).not.toContain("13900001234");
    expect(await 话(教练, 没号)).toBe(await 话(系统, 没号));
    // 事务里（占着主连接）：不去查是谁，直接打码；真去查会等到取连接超时
    const 事务里 = await 以(教练, () => prisma.$transaction((tx) => 客户跨线问题(外丙.id, [带号], tx), { timeout: 3000 }));
    expect(事务里).toBe(教练的);
  });
});
