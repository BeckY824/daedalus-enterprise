/**
 * 公海转回冷却 · 离职交接发起（E-926）：发起时按这次要交的对象挡冷却中的接手人（提示剩余天数）、给别人放行、平均接手人名单滤掉冷却中的人、平均发起也挡。
 * 时间都以 Date.now() 为基准偏移，不写死日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { deactivateUser } from "@/app/(app)/settings/actions";
import { 交接平均, 交接客户, 交接全部, 交接项目 } from "@/app/(app)/projects/handover/actions";
import { 平均接手人们 } from "@/lib/enterprise/offboard-handover";
import { 以谁的身份 } from "@/lib/enterprise/visibility";

let 系统: string, 上级: string, 离职: string, 甲: string, 乙: string, 丙: string;
let 号 = 0;
const 天 = 86400_000;
const 当 = (id: string, role = "SALES") => { mocks.user = { ...mocks.user, id, role, name: id }; };
const 建人 = async (email: string, bizRole: string, managerId: string | null = null, role = "SALES") => {
  const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole, managerId } });
  return id;
};
const 建客户 = async (owner: string) => (await prisma.customer.create({ data: { name: `客户${String(++号).padStart(2, "0")}`, phone: `1390000${String(号).padStart(4, "0")}`, salesOwnerId: owner, followStatus: "待跟进" } })).id;
const 放痕客户 = (c: string, from: string, 前天: number) => prisma.customerOwnerLog.create({ data: { customerId: c, userId: from, fromOwnerId: from, toOwnerId: "占位", kind: "pool-release", at: new Date(Date.now() - 前天 * 天) } });
const 待确认数 = () => prisma.entHandover.count({ where: { kind: "离职", status: "待确认" } });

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
  丙 = await 建人("c", "sales", 上级);
  当(系统, "ADMIN");
  await deactivateUser(离职, "");
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("离职交接发起挡冷却", () => {
  it("交一位客户：接手人在冷却中挡（剩余天数、不带日期、不建交接）；交给别人放行；满期放行", async () => {
    const c = await 建客户(离职);
    await 放痕客户(c, 甲, 10);
    const r = await 交接客户(离职, c, 甲);
    expect(r.ok).toBe(false);
    if (!r.ok) { expect(r.error).toMatch(/\d+ ?天/); expect(r.error).not.toMatch(/\d{4}-\d{2}-\d{2}/); }
    expect(await 待确认数()).toBe(0);
    expect((await 交接客户(离职, c, 乙)).ok).toBe(true);
    expect(await 待确认数()).toBe(1);
  });
  it("满期后同一个人放行", async () => {
    const c = await 建客户(离职);
    await 放痕客户(c, 甲, 400);
    expect((await 交接客户(离职, c, 甲)).ok).toBe(true);
  });
  it("全部交给：名下有一位客户他在冷却中就挡；别人放行", async () => {
    const c1 = await 建客户(离职);
    await 建客户(离职);
    await 放痕客户(c1, 甲, 5);
    expect((await 交接全部(离职, 甲)).ok).toBe(false);
    expect(await 待确认数()).toBe(0);
    expect((await 交接全部(离职, 乙)).ok).toBe(true);
  });
  it("交一个项目：接手人对该项目在冷却中挡；别人放行", async () => {
    await prisma.setting.upsert({ where: { key: "business" }, update: { value: JSON.stringify({ projectMode: true }) }, create: { key: "business", value: JSON.stringify({ projectMode: true }) } });
    invalidateSettingsCache();
    const c = await 建客户(离职);
    const p = (await prisma.project.create({ data: { name: "项目一", customerId: c, ownerId: 离职, creatorId: 离职 } })).id;
    await prisma.projectNodeLog.create({ data: { projectId: p, userId: 甲, kind: "pool-release", fromOwnerId: 甲, toOwnerId: null, at: new Date(Date.now() - 3 * 天), toPhase: "线索", toNode: "新线索" } });
    expect((await 交接项目(离职, p, 甲)).ok).toBe(false);
    expect((await 交接项目(离职, p, 乙)).ok).toBe(true);
  });
});

describe("平均移交", () => {
  it("接手人名单滤掉对这批客户在冷却中的人；满期（注入时钟）又回来；挑不到人走原路", async () => {
    const c = await 建客户(离职);
    await 建客户(离职);
    await 放痕客户(c, 甲, 10);
    当(系统, "ADMIN");
    const 看 = async (现在?: Date) => (await 以谁的身份(系统, async () => (await 平均接手人们({ id: 系统, role: "ADMIN" } as never, [离职], 现在)).get(离职)!)).map((u) => u.id).sort();
    expect(await 看()).toEqual([乙, 丙].sort());
    expect(await 看(new Date(Date.now() + 400 * 天))).toEqual([甲, 乙, 丙].sort());
  });
  it("平均发起：勾了冷却中的人服务端也拒（不在范围），不勾他放行、一笔不多发", async () => {
    const c = await 建客户(离职);
    await 建客户(离职);
    await 放痕客户(c, 甲, 10);
    const 拒 = await 交接平均(离职, [甲, 乙]);
    expect(拒.ok).toBe(false);
    expect(await 待确认数()).toBe(0);
    const 过 = await 交接平均(离职, [乙, 丙]);
    expect(过.ok).toBe(true);
    expect(await 待确认数()).toBe(2);
  });
});
