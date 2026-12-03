/**
 * E-805 s7（增量审三条建议）：
 *   1. 只勾 1 位、离职者名下有单条交接在等、没排除没筛选：照平均那一笔（客户类）发，不走会被拦的整包「全部交给」
 *   2. 离职带走一批客户 入口对客户 id 去重（历史负责人只记一行）
 *   3. 批量确认：同事待分配项目、已停用同事进行中的项目跟着走并清 awaitAssignAt；将回收提醒不标「接手带来」、收回提醒不跟着走
 * （以下 s4 说明保留，是同一套夹具）
 * E-805 审查必改（s4）：
 *   - 平均移交的接手人 = 离职者直属上级名下具备承接资格的成员（上级办 = 他的下属；系统管理员代办 = 离职者原直属上级的下属），服务端按同一份核，名单外的拒
 *   - 只有 1 位接手人：有排除名单或筛选就照平均那一笔发（预览和实际一致）；没排除没筛选才是整包「全部」
 *   - 一笔 500 位客户的「客户」交接，接手人确认在事务上限内完成（批量转，不逐位 带走一位）；持有上限超了整笔回滚
 *   - 读名单按 name、id 排（同名客户顺序稳定）
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { deactivateUser } from "@/app/(app)/settings/actions";
import { 交接平均, 交接客户 } from "@/app/(app)/projects/handover/actions";
import { 确认交接 } from "@/app/(app)/customers/handover-actions";
import { 将回收提醒 } from "@/lib/project/timeout";
import { 离职带走一批客户 } from "@/lib/offboard-move";

let 系统: string, 上级: string, 离职: string, 甲: string, 乙: string;
let 号 = 0;
const 当 = (id: string, role = "SALES") => { mocks.user = { ...mocks.user, id, role, name: id }; };
const 建人 = async (email: string, bizRole: string | null, managerId: string | null = null, role = "SALES") => {
  const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
  if (bizRole) await prisma.entMember.create({ data: { userId: id, bizRole, managerId } });
  return id;
};
const 建客户 = async (owner: string, level?: string) => {
  const c = await prisma.customer.create({ data: { name: `客户${String(++号).padStart(4, "0")}`, phone: `1390${String(号).padStart(7, "0")}`, salesOwnerId: owner, followStatus: "待跟进" } });
  if (level) await prisma.customerExtra.create({ data: { customerId: c.id, level } });
  return c;
};
const 待确认们 = () => prisma.entHandover.findMany({ where: { kind: "离职", status: "待确认" }, orderBy: { createdAt: "asc" } });
const 停 = async () => { 当(系统, "ADMIN"); await deactivateUser(离职, ""); };
const ids = (s: string) => JSON.parse(s) as string[];

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  号 = 0;
  系统 = await 建人("sys", "director", null, "ADMIN");
  上级 = await 建人("mgr", "sales_mgr");
  离职 = await 建人("leaver", "sales", 上级);
  甲 = await 建人("a", "sales", 上级);
  乙 = await 建人("b", "sales", 上级);
  await 建人("c", "sales", 上级);
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });


describe("s7 ① 只勾 1 位、有单条交接在等", () => {
  it("没排除没筛选：发一笔客户类（不含被单条盖住的），不报「单条交接在等」；没单条在等才是整包", async () => {
    const cs = [];
    for (let i = 0; i < 4; i++) cs.push(await 建客户(离职));
    await 停();
    当(上级);
    expect(await 交接客户(离职, cs[0].id, 乙)).toMatchObject({ ok: true });
    expect(await 交接平均(离职, [甲])).toMatchObject({ ok: true });
    const 行 = (await 待确认们()).filter((h) => h.toUserId === 甲);
    expect(行).toHaveLength(1);
    expect(行[0].way).toBe("客户");
    expect(ids(行[0].customerIds).sort()).toEqual(cs.slice(1).map((c) => c.id).sort());
    await prisma.entHandover.deleteMany({});
    expect(await 交接平均(离职, [甲])).toMatchObject({ ok: true });
    expect((await 待确认们()).map((h) => h.way)).toEqual(["全部"]);
  });
});

describe("s7 ② 离职带走一批客户去重", () => {
  it("同一客户 id 传两次：只转一次、历史负责人只记一行", async () => {
    const c = await 建客户(离职);
    const r = await prisma.$transaction((tx) => 离职带走一批客户(tx, [c.id, c.id], 离职, 甲, 系统, true));
    expect(r.转了).toEqual([c.id]);
    expect(await prisma.customerOwnerLog.count({ where: { customerId: c.id } })).toBe(1);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: c.id } })).salesOwnerId).toBe(甲);
  });
});

describe("s7 ③ 批量确认带走的项目与提醒", () => {
  it("同事待分配、已停用同事进行中的项目跟着走并清 awaitAssignAt；将回收提醒搬但不标接手带来、收回提醒不搬", async () => {
    const c = await 建客户(离职);
    const 旁 = await 建客户(离职); // 单独指定的，排除在外，让这笔是「客户」类（批量确认那一条路）
    const 停同事 = await 建人("gone", "sales", 上级);
    await prisma.user.update({ where: { id: 停同事 }, data: { active: false } });
    const 建项目 = (name: string, ownerId: string, extra: object = {}) => prisma.project.create({ data: { name, customerId: c.id, ownerId, creatorId: ownerId, phase: "线索", ...extra } });
    const 自己的 = await 建项目("自己的", 离职);
    const 待分配 = await 建项目("同事待分配", 乙, { awaitAssignAt: new Date() });
    const 停的 = await 建项目("停用同事的", 停同事);
    const 将回收 = await prisma.task.create({ data: { title: 将回收提醒("自己的", "线索", "2026-12-31"), customerId: c.id, ownerId: 离职 } });
    const 收回 = await prisma.task.create({ data: { title: "项目「自己的」已回到线索公海", customerId: c.id, ownerId: 离职 } });
    const 普通 = await prisma.task.create({ data: { title: "回电", customerId: c.id, ownerId: 离职 } });
    await 停();
    当(上级);
    expect(await 交接平均(离职, [甲], [旁.id])).toMatchObject({ ok: true });
    const [h] = (await 待确认们()).filter((x) => x.toUserId === 甲);
    expect(h.way).toBe("客户");
    await prisma.entHandover.deleteMany({ where: { id: { not: h.id } } });
    当(甲);
    expect(await 确认交接(h.id)).toMatchObject({ ok: true });
    const 看 = (id: string) => prisma.project.findUniqueOrThrow({ where: { id } });
    expect((await 看(自己的.id)).ownerId).toBe(甲);
    expect(await 看(待分配.id)).toMatchObject({ ownerId: 甲, awaitAssignAt: null });
    expect(await 看(停的.id)).toMatchObject({ ownerId: 甲, awaitAssignAt: null });
    const 任 = (id: string) => prisma.task.findUniqueOrThrow({ where: { id } });
    expect(await 任(普通.id)).toMatchObject({ ownerId: 甲, carriedFrom: expect.any(String) });
    expect(await 任(将回收.id)).toMatchObject({ ownerId: 甲, carriedFrom: null });
    expect(await 任(收回.id)).toMatchObject({ ownerId: 离职, carriedFrom: null });
  }, 60_000);
});
