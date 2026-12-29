/**
 * T-1477：成员在职分段。停用记离职日，恢复开新段、从返岗当天重新算，资料里能改入职日期。
 * 时间全用 2000 年的固定时钟。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 算不算个人, 入职日问题, type 在职段 } from "@/lib/enterprise/tenure";
import { 上次离职们 } from "@/lib/enterprise/tenure-db";
import { beijingDay } from "@/lib/business-clock";
import { deactivateUser, saveUser } from "@/app/(app)/settings/actions";
import { reactivateUser } from "@/app/(app)/settings/member-status-actions";
import { 改入职日期Action, 就用恢复那天Action } from "@/app/(app)/settings/tenure-actions";

const 时 = (日: string, 点 = "12:00") => new Date(`${日}T${点}:00+08:00`);
const 到 = (日: string, 点?: string) => vi.setSystemTime(时(日, 点));

let 管: { id: string; name: string; email: string; role: string }, 甲: string, 乙: string;
const 造人 = async (key: string, role: string, bizRole: string) => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role };
};
const 段 = async (userId = 甲) =>
  (await prisma.entTenure.findMany({ where: { userId } }))
    .sort((a, b) => (a.endAt?.getTime() ?? Infinity) - (b.endAt?.getTime() ?? Infinity))
    .map((d) => [d.startAt && beijingDay(d.startAt), d.endAt && beijingDay(d.endAt)]);
const 判 = async (建: string, 成: string | null, userId = 甲) =>
  算不算个人(时(建), 成 ? 时(成) : null, await prisma.entTenure.findMany({ where: { userId } }));
/** 操作日志的时刻是库按真钟自动写的，对到用例里的那一刻 */
const 对日志 = (action: string, 日: string, 点?: string) => prisma.auditLog.updateMany({ where: { action, entityId: 甲, at: { gt: 时("2001-01-01") } }, data: { at: 时(日, 点) } });
const 停 = async (日: string, 点?: string) => { 到(日, 点); expect(await deactivateUser(甲, 乙)).toMatchObject({ ok: true }); await 对日志("deactivate", 日, 点); };
const 复 = async (日: string, 入职日?: string, 点?: string) => { 到(日, 点); expect(await reactivateUser(甲, 入职日)).toMatchObject({ ok: true }); await 对日志("reactivate", 日, 点); };
const 在职 = async () => (await prisma.user.findUniqueOrThrow({ where: { id: 甲 } })).active;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); 到("2000-01-03");
  await resetDb(); invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "ADMIN", "director");
  甲 = (await 造人("s1", "SALES", "sales")).id;
  乙 = (await 造人("s2", "SALES", "sales")).id;
  mocks.user = { ...管 };
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

describe("判法（纯函数）", () => {
  const 段们: 在职段[] = [
    { startAt: null, endAt: 时("2000-02-10", "09:00") },
    { startAt: 时("2000-03-01", "00:00"), endAt: 时("2000-04-10") },
    { startAt: 时("2000-05-01", "00:00"), endAt: null },
  ];
  const 算 = (建: string, 成: string | null, 段 = 段们) => 算不算个人(时(建, "23:00"), 成 ? 时(成, "23:30") : null, 段);
  it("没有段、当前段没填入职日：全算", () => {
    expect(算("2000-01-01", null, [])).toBe(true);
    expect(算("2000-01-01", null, [{ startAt: null, endAt: null }])).toBe(true);
  });
  it("返岗当天新建的算；离职当天成交的算，晚一天不算", () => {
    expect(算("2000-05-01", null)).toBe(true);
    expect(算("2000-02-01", "2000-02-10")).toBe(true);
    expect(算("2000-02-01", "2000-02-11")).toBe(false);
    expect(算("2000-02-01", null)).toBe(false);
  });
  it("两次离职返岗：各段只认自己段里成交的", () => {
    expect(算("2000-03-05", "2000-04-10")).toBe(true);
    expect(算("2000-03-05", "2000-05-02")).toBe(false);
    expect(算("2000-02-01", "2000-03-05")).toBe(false);
  });
  it("日期校验", () => {
    expect(入职日问题("2000-01-02", "2000-01-03", "2000-01-09")).toContain("不能早于上次离职日");
    expect(入职日问题("2000-01-10", null, "2000-01-09")).toContain("不能晚于今天");
    expect(入职日问题("2000-02-30", null, "2000-03-09")).toContain("不对");
    expect(入职日问题("2000-01-03", "2000-01-03", "2000-01-09")).toBeNull();
  });
});

describe("停用、恢复", () => {
  it("一次离职返岗：离职前成交的算，没成交的不算", async () => {
    await 停("2000-02-10");
    expect(await 段()).toEqual([[null, "2000-02-10"]]);
    await 复("2000-03-01");
    expect(await 段()).toEqual([[null, "2000-02-10"], ["2000-03-01", null]]);
    expect(await 判("2000-02-01", "2000-02-10")).toBe(true);
    expect(await 判("2000-02-01", "2000-03-02")).toBe(false);
    expect(await 判("2000-03-01", null)).toBe(true);
  });
  it("两次离职返岗", async () => {
    await 停("2000-02-10"); await 复("2000-03-01"); await 停("2000-04-10"); await 复("2000-05-01");
    expect(await 段()).toEqual([[null, "2000-02-10"], ["2000-03-01", "2000-04-10"], ["2000-05-01", null]]);
    expect(await 判("2000-03-05", "2000-04-01")).toBe(true);
    expect(await 判("2000-03-05", null)).toBe(false);
  });
  it("当天离职当天恢复；恢复后又马上停用", async () => {
    await 停("2000-02-10", "09:00"); await 复("2000-02-10", undefined, "10:00"); await 停("2000-02-10", "11:00");
    expect(await 段()).toEqual([[null, "2000-02-10"], ["2000-02-10", "2000-02-10"]]);
    expect(await 判("2000-02-01", "2000-02-10")).toBe(true);
  });
  it("恢复时改日期：早于离职日、晚于今天都拒，人还停着、段不变；合法的照填", async () => {
    await 停("2000-02-10");
    到("2000-03-01");
    expect(await reactivateUser(甲, "2000-02-09")).toMatchObject({ ok: false });
    expect(await reactivateUser(甲, "2000-03-02")).toMatchObject({ ok: false });
    expect(await 在职()).toBe(false);
    expect(await 段()).toHaveLength(1);
    await 复("2000-03-01", "2000-02-20");
    expect((await 段())[1]).toEqual(["2000-02-20", null]);
  });
  it("停用时记离职日失败：整笔回滚，人还在职", async () => {
    await prisma.$executeRawUnsafe(`CREATE TRIGGER t1477_fail BEFORE INSERT ON "EntTenure" BEGIN SELECT RAISE(ABORT, 'x'); END`);
    try {
      await expect(deactivateUser(甲, 乙)).rejects.toThrow();
      expect(await 在职()).toBe(true);
    } finally { await prisma.$executeRawUnsafe(`DROP TRIGGER t1477_fail`); }
    expect(await 段()).toEqual([]);
  });
  it("两人同时恢复：只开一段", async () => {
    await 停("2000-02-10"); 到("2000-03-01");
    await Promise.all([reactivateUser(甲), reactivateUser(甲)]);
    expect(await 段()).toHaveLength(2);
    expect(await prisma.auditLog.count({ where: { action: "reactivate", entityId: 甲 } })).toBe(1);
  });
  it("编辑成员拨回在职（第二个恢复入口）也开新段", async () => {
    await 停("2000-02-10"); 到("2000-03-01");
    expect(await saveUser({ id: 甲, name: "测试s1", email: "s1@x", title: "", role: "SALES", active: true })).toMatchObject({ ok: true });
    expect(await 段()).toEqual([[null, "2000-02-10"], ["2000-03-01", null]]);
  });
  it("老数据：离职日从操作日志取", async () => {
    await 停("2000-02-10"); await prisma.entTenure.deleteMany();
    await 复("2000-03-01");
    expect(await 段()).toEqual([[null, "2000-02-10"], ["2000-03-01", null]]);
  });
  it("哪里都查不到离职日：按入职日前一天算，离职前成交的仍算；不当「上次离职」、不挡改日期", async () => {
    await prisma.user.update({ where: { id: 甲 }, data: { active: false } });
    await 复("2000-03-01");
    expect(await 段()).toEqual([[null, "2000-02-29"], ["2000-03-01", null]]);
    expect(await 判("2000-01-05", "2000-02-01")).toBe(true);
    expect(await 判("2000-01-05", "2000-03-01")).toBe(false);
    expect((await 上次离职们(prisma, [甲])).size).toBe(0);
    expect(await 改入职日期Action(甲, "2000-02-15")).toMatchObject({ ok: true });
    expect(await 段()).toEqual([[null, "2000-02-14"], ["2000-02-15", null]]);
  });
});

describe("资料里的入职日期", () => {
  it("没填的老同事全算；改早、改晚、清空都记日志带前后值", async () => {
    expect(await 判("2000-01-01", null)).toBe(true);
    到("2000-06-01");
    for (const 日 of ["2000-03-01", "2000-02-01", "2000-04-01", null]) expect(await 改入职日期Action(甲, 日)).toMatchObject({ ok: true });
    expect(await 段()).toEqual([[null, null]]); // 没离过职：不补离职段
    const 志 = await prisma.auditLog.findMany({ where: { action: "tenure-start", entityId: 甲 } });
    expect(志).toHaveLength(4);
    expect(志.map((l) => l.summary).join()).toContain("2000-03-01 → 2000-02-01");
  });
  it("晚于今天、停用的人、非系统管理员都改不了", async () => {
    expect(await 改入职日期Action(甲, "2000-01-04")).toMatchObject({ ok: false });
    const 销 = await prisma.user.findUniqueOrThrow({ where: { id: 乙 } });
    mocks.user = { id: 销.id, name: 销.name, email: 销.email, role: 销.role };
    await expect(改入职日期Action(甲, "2000-01-01")).rejects.toThrow("FORBIDDEN");
    await expect(就用恢复那天Action(甲)).rejects.toThrow("FORBIDDEN");
    mocks.user = { ...管 };
    await 停("2000-02-10");
    expect(await 改入职日期Action(甲, "2000-01-01")).toMatchObject({ ok: false });
  });
  it("上线前恢复过的人点「就用这天」：两段一起补；再点说已经有人填过", async () => {
    await 停("2000-02-10"); await 复("2000-03-01"); await prisma.entTenure.deleteMany();
    到("2000-06-01");
    expect(await 就用恢复那天Action(甲)).toMatchObject({ ok: true });
    expect(await 段()).toEqual([[null, "2000-02-10"], ["2000-03-01", null]]);
    expect(await 就用恢复那天Action(甲)).toMatchObject({ ok: false });
  });
  it("「就用这天」而日志里没有离职记录：前段按前一天补", async () => {
    到("2000-03-01");
    await prisma.auditLog.create({ data: { userId: 管.id, userName: 管.name, action: "reactivate", entity: "User", entityId: 甲, summary: "x", at: 时("2000-03-01") } });
    到("2000-06-01");
    expect(await 就用恢复那天Action(甲)).toMatchObject({ ok: true });
    expect(await 段()).toEqual([[null, "2000-02-29"], ["2000-03-01", null]]);
  });
});
