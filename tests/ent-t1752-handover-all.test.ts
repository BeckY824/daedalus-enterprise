/** T-1752 离职交接「全部交给」带跨线确认（走真动作）。数据全是编的，不依赖今天 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "boss", email: "boss", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, requireAdmin: async () => mocks.user }));
vi.mock("@/lib/business", async (原) => { const m = await 原<typeof import("@/lib/business")>(); return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) }; });

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 规则 } from "@/lib/enterprise/rules";

import { 交接全部, 交接平均, 交接客户, 交接人工指定 } from "@/app/(app)/projects/handover/actions";
import { 读离职交接 } from "@/lib/enterprise/offboard-handover";
import { 确认交接 } from "@/app/(app)/customers/handover-actions";

let 走 = "", 接 = "", 客 = "";
const 建人 = async (email: string, bizRole: string, line: "内贸" | "外贸", active = true, managerId: string | null = null, role = "SALES") => {
  const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x", active } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole, line, managerId } });
  return id;
};
const 全交 = 交接全部 as unknown as (from: string, to: string, 筛?: unknown, 确认?: unknown) => ReturnType<typeof 交接全部>;
let 客2 = "", 项 = "", 外项 = "";

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  Object.assign(mocks.user, { role: "ADMIN" });
  mocks.user.id = await 建人("boss", "director", "内贸", true, null, "ADMIN");
  走 = await 建人("gone", "sales", "内贸", false, mocks.user.id);
  接 = await 建人("to", "sales", "外贸", true, mocks.user.id);
  客 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13900000001", salesOwnerId: 走, bizLine: "内贸", addrProvince: "甲省" } })).id;
  客2 = (await prisma.customer.create({ data: { name: "客户乙", phone: "13900000002", salesOwnerId: 走, bizLine: "内贸", addrProvince: "乙省" } })).id;
  项 = await 建项目(客, 走, "内贸");
  const 同事 = await 建人("mate", "sales", "内贸", true, mocks.user.id);
  const 别人客 = (await prisma.customer.create({ data: { name: "客户丙", phone: "13900000003", salesOwnerId: 同事, bizLine: "内贸" } })).id;
  外项 = await 建项目(别人客, 走, "内贸");
});
afterEach(() => { vi.unstubAllEnvs(); });

const 建项目 = async (customerId: string, ownerId: string, bizLine: string) =>
  (await prisma.project.create({ data: { name: "项目甲", customerId, ownerId, creatorId: ownerId, bizLine, phase: "商机", node: "痛点挖掘" } })).id;
const 认 = (种: "客户" | "项目", id: string, 新线 = "外贸") => ({ 种, id, 原负责人: 走, 原线: "内贸", 新线 });
// 挂在别人客户上的项目（外项）一样要选线（和单条交项目一致），不留在离职人名下
const 齐 = () => [认("客户", 客), 认("客户", 客2), 认("项目", 项), 认("项目", 外项)];
const 归 = async () => ({
  客户: await Promise.all([客, 客2].map(async (id) => { const c = await prisma.customer.findUniqueOrThrow({ where: { id } }); return [c.salesOwnerId, c.bizLine]; })),
  项目: await Promise.all([项, 外项].map(async (id) => { const p = await prisma.project.findUniqueOrThrow({ where: { id } }); return [p.ownerId, p.bizLine]; })),
});
const 接手确认 = async () => {
  const 单 = (await prisma.entHandover.findFirstOrThrow({ where: { status: "待确认" } })).id;
  Object.assign(mocks.user, { id: 接, role: "SALES" });
  return 确认交接(单);
};

describe("全部交给另一条线的人", () => {
  it("项目个数只数没结束的：回执和发起前一个数", async () => {
    await prisma.entMember.update({ where: { userId: 接 }, data: { line: "内贸" } });
    const 结束 = await 建项目(客, 走, "内贸");
    await prisma.project.update({ where: { id: 结束 }, data: { result: "赢单" } });
    const [p] = (await 读离职交接(mocks.user)).filter((x) => x.id === 走);
    expect(p.客户.reduce((n, c) => n + (c.在推项目数 ?? c.项目数), p.项目.length)).toBe(2);
    const r = await 全交(走, 接);
    expect(r.ok ? r.message : r.error).toContain("2 位客户、2 个项目");
  });
  it("没带确认：拒，写还有几处要选业务线，一行不写", async () => {
    const r = await 全交(走, 接);
    expect(r.ok ? "" : r.error).toBe("还有 4 处要选业务线，没有发起");
    expect(await prisma.entHandover.count()).toBe(0);
  });
  it.each<[string, () => unknown[], RegExp]>([
    ["少一条", () => 齐().slice(1), /还有 1 处要选业务线/],
    ["多一条", () => [...齐(), 认("客户", "没有这位")], /刚被改过/],
    ["少了挂在别人客户上的项目", () => 齐().slice(0, 3), /还有 1 处要选业务线/],
    ["线名乱写", () => [...齐().slice(1), 认("客户", 客, "别的")], /只能选内贸或外贸/],
  ])("%s：整批拒，一行不写", async (_名, 确认, 话) => {
    const 前 = await 归();
    const r = await 全交(走, 接, undefined, 确认());
    expect(r.ok ? "" : r.error).toMatch(话);
    expect(await prisma.entHandover.count()).toBe(0);
    expect(await 归()).toEqual(前);
  });
  it("带齐确认：一张单装全部条目；接手人确认后客户和随客户的项目过去，线照确认的改；别人客户上的别线项目同样过去", async () => {
    const 确认 = [认("客户", 客), 认("客户", 客2, "内贸"), 认("项目", 项, "内贸"), 认("项目", 外项)];
    const r = await 全交(走, 接, undefined, 确认);
    expect(r).toMatchObject({ ok: true });
    expect(r).not.toHaveProperty("留别线");
    const 单 = await prisma.entHandover.findMany();
    expect(单).toHaveLength(1);
    expect(JSON.parse(单[0].lineConfirm ?? "null")).toEqual(确认);
    expect(await 接手确认()).toMatchObject({ ok: true });
    expect(await 归()).toEqual({ 客户: [[接, "外贸"], [接, "内贸"]], 项目: [[接, "内贸"], [接, "外贸"]] });
  });
  it("发起后不是第一位的客户被改过线：确认时拒，说刚改过，不转", async () => {
    expect(await 全交(走, 接, undefined, 齐())).toMatchObject({ ok: true });
    const [, 后] = JSON.parse((await prisma.entHandover.findFirstOrThrow()).customerIds) as string[];
    await prisma.customer.update({ where: { id: 后 }, data: { bizLine: "外贸" } });
    const r = await 接手确认();
    expect(r.ok ? "" : r.error).toMatch(/刚被改过/);
    expect((await 归()).项目).toEqual([[走, "内贸"], [走, "内贸"]]);
  });
  it("发起后名下多出一位别线客户：确认时拒，不带着没确认的转过去", async () => {
    expect(await 全交(走, 接, undefined, 齐())).toMatchObject({ ok: true });
    await prisma.customer.create({ data: { name: "客户丁", phone: "13900000004", salesOwnerId: 走, bizLine: "内贸" } });
    const r = await 接手确认();
    expect(r.ok ? "" : r.error).toMatch(/在发起后被改过/);
  });
  it("发起后有一位客户已换给别人：其余照确认的转", async () => {
    expect(await 全交(走, 接, undefined, 齐())).toMatchObject({ ok: true });
    await prisma.customer.update({ where: { id: 客2 }, data: { salesOwnerId: mocks.user.id } });
    expect(await 接手确认()).toMatchObject({ ok: true });
    expect((await 归()).项目).toEqual([[接, "外贸"], [接, "外贸"]]);
  });
  it("带筛选只交一部分：只要求这部分的确认，剩下的不动", async () => {
    const 筛 = { 省: ["甲省"] };
    const 拒 = await 全交(走, 接, 筛);
    expect(拒.ok ? "" : 拒.error).toBe("还有 2 处要选业务线，没有发起");
    const r = await 全交(走, 接, 筛, [认("客户", 客), 认("项目", 项, "内贸")]);
    expect(r).toMatchObject({ ok: true });
    expect((r as { message: string }).message).toContain("筛出的 1 位客户、1 个项目");
    expect(r).not.toHaveProperty("留别线");
    expect(await 接手确认()).toMatchObject({ ok: true });
    expect(await 归()).toEqual({ 客户: [[接, "外贸"], [走, "内贸"]], 项目: [[接, "内贸"], [走, "内贸"]] });
  });
  it("带筛选点全部交给：回执项目数只数筛出客户的没结束项目", async () => {
    await prisma.entMember.update({ where: { userId: 接 }, data: { line: "内贸" } });
    await 建项目(客, 走, "内贸");
    const 结束 = await 建项目(客, 走, "内贸");
    await prisma.project.update({ where: { id: 结束 }, data: { result: "赢单" } });
    await 建项目(客2, 走, "内贸"); // 没筛中的客户，不数
    const r = await 全交(走, 接, { 省: ["甲省"] });
    expect(r.ok ? r.message : r.error).toContain("筛出的 1 位客户、2 个项目");
  });
  // 复现：单条 / 平均 / 带筛选的回执漏数已停用同事进行中的项目（发起前的数和接手确认后实际过去的都含它）
  it("回执项目数含已停用同事进行中的项目，和发起前一个数", async () => {
    await prisma.entMember.update({ where: { userId: 接 }, data: { line: "内贸" } });
    const 停 = await 建人("off", "sales", "内贸", false, mocks.user.id);
    await 建项目(客, 停, "内贸");
    const r = await 全交(走, 接, { 省: ["甲省"] });
    expect(r.ok ? r.message : r.error).toContain("筛出的 1 位客户、2 个项目");
  });
  const 停两项 = async () => {
    await prisma.entMember.update({ where: { userId: 接 }, data: { line: "内贸" } });
    const 停 = await 建人("off", "sales", "内贸", false, mocks.user.id);
    await 建项目(客, 停, "内贸");
    await 建项目(客, 停, "外贸"); // 别线：接手时留下，不数
  };
  const 话 = (r: Awaited<ReturnType<typeof 交接全部>>) => (r.ok ? r.message : r.error);
  it("单条交客户：回执含已停用同事进行中的、不含其别线项目", async () => {
    await 停两项();
    expect(话(await 交接客户(走, 客, 接))).toContain("1 位客户、2 个项目");
  });
  it("平均交：回执含已停用同事进行中的、不含其别线项目", async () => {
    await 停两项();
    expect(话(await 交接平均(走, [接], [客2]))).toContain("1 位客户、2 个项目");
  });
  it("人工指定：回执含已停用同事进行中的、不含其别线项目", async () => {
    await 停两项();
    await prisma.entMember.update({ where: { userId: mocks.user.id }, data: { line: null } }); // 系统管理员 = 没设线的总管理
    await setSetting(规则.线索分配.key, true);
    await setSetting(自动分配不参与key, Object.fromEntries((await prisma.user.findMany({ where: { active: true }, select: { id: true } })).map((u) => [u.id, "暂停"])));
    invalidateSettingsCache();
    expect(话(await 交接人工指定(走, 接, { 客户: 客 }, "没别人可接"))).toContain("1 位客户、2 个项目");
  });
  it("已停用同事进行中的项目：发起前数在内，接手确认后随客户过去", async () => {
    await prisma.entMember.update({ where: { userId: 接 }, data: { line: "内贸" } });
    const 停 = await 建人("off", "sales", "内贸", false, mocks.user.id);
    const 停项 = await 建项目(客, 停, "内贸");
    const p = (await 读离职交接(mocks.user)).find((x) => x.id === 走)!;
    const c = p.客户.find((x) => x.id === 客)!;
    expect(c.在推项目数 ?? c.项目数).toBe(2);
    expect(await 全交(走, 接, { 省: ["甲省"] })).toMatchObject({ ok: true });
    expect(await 接手确认()).toMatchObject({ ok: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 停项 } })).ownerId).toBe(接);
  });
  it("同线：不带确认照旧发起、确认，单上没有 lineConfirm", async () => {
    await prisma.entMember.update({ where: { userId: 接 }, data: { line: "内贸" } });
    expect(await 全交(走, 接)).toMatchObject({ ok: true });
    expect((await prisma.entHandover.findFirstOrThrow()).lineConfirm).toBeNull();
    expect(await 接手确认()).toMatchObject({ ok: true });
    expect(await 归()).toEqual({ 客户: [[接, "内贸"], [接, "内贸"]], 项目: [[接, "内贸"], [接, "内贸"]] });
  });
  const 全同线 = async () => {
    await prisma.entMember.update({ where: { userId: 接 }, data: { line: "内贸" } });
    await prisma.project.update({ where: { id: 外项 }, data: { bizLine: "外贸" } });
  };
  it("客户同线、只有别人客户上的项目别线：没带确认不发起；选好后项目、待办、计划一起归接手人", async () => {
    await 全同线();
    const { customerId } = await prisma.project.findUniqueOrThrow({ where: { id: 外项 } });
    const 待办 = (await prisma.task.create({ data: { title: "事", customerId, ownerId: 走 } })).id;
    const 计划 = (await prisma.followPlan.create({ data: { subject: "事", plannedAt: new Date(0), customerId, ownerId: 走, projectId: 外项 } })).id;
    const 拒 = await 全交(走, 接);
    expect(拒.ok ? "" : 拒.error).toBe("还有 1 处要选业务线，没有发起");
    expect(await prisma.entHandover.count()).toBe(0);
    const 选 = [{ ...认("项目", 外项, "内贸"), 原线: "外贸" }];
    expect(await 全交(走, 接, undefined, 选)).toMatchObject({ ok: true });
    expect(await 接手确认()).toMatchObject({ ok: true });
    expect((await 归()).项目[1]).toEqual([接, "内贸"]);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: 待办 } })).ownerId).toBe(接);
    expect((await prisma.followPlan.findUniqueOrThrow({ where: { id: 计划 } })).ownerId).toBe(接);
  });
  it("名下只有别人客户上的别线项目（一位客户没有）：先选，选好能确认", async () => {
    await 全同线();
    await prisma.customer.updateMany({ where: { salesOwnerId: 走 }, data: { salesOwnerId: mocks.user.id } });
    await prisma.project.delete({ where: { id: 项 } });
    const 拒 = await 全交(走, 接);
    expect(拒.ok ? "" : 拒.error).toBe("还有 1 处要选业务线，没有发起");
    expect(await 全交(走, 接, undefined, [{ ...认("项目", 外项, "内贸"), 原线: "外贸" }])).toMatchObject({ ok: true });
    expect(await 接手确认()).toMatchObject({ ok: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 外项 } })).ownerId).toBe(接);
  });
  it("带筛选、客户同线、随客户的项目别线：没带确认不发起", async () => {
    await prisma.entMember.update({ where: { userId: 接 }, data: { line: "内贸" } });
    await prisma.project.update({ where: { id: 项 }, data: { bizLine: "外贸" } });
    const 拒 = await 全交(走, 接, { 省: ["甲省"] });
    expect(拒.ok ? "" : 拒.error).toBe("还有 2 处要选业务线，没有发起");
    expect(await prisma.entHandover.count()).toBe(0);
  });
  it("平均移交、客户同线、随客户的项目别线：同样先选", async () => {
    await prisma.entMember.update({ where: { userId: 接 }, data: { line: "内贸" } });
    await prisma.project.update({ where: { id: 项 }, data: { bizLine: "外贸" } });
    const r = await 交接平均(走, [接]);
    expect(r.ok ? "" : r.error).toBe("还有 2 处要选业务线，没有发起");
    expect(await prisma.entHandover.count()).toBe(0);
  });
  it("老的在途单没带线：确认不报错，别线项目照原规矩留下", async () => {
    await prisma.entHandover.create({ data: { kind: "离职", way: "全部", fromUserId: 走, toUserId: 接, byUserId: mocks.user.id, customerIds: JSON.stringify([客, 客2]) } });
    await prisma.entMember.update({ where: { userId: 接 }, data: { line: "内贸" } });
    await prisma.project.update({ where: { id: 外项 }, data: { bizLine: "外贸" } });
    expect(await 接手确认()).toMatchObject({ ok: true });
    expect((await 归()).项目).toEqual([[接, "内贸"], [走, "外贸"]]);
  });
});
