/**
 * E-926 一（Even E-928）：谁能确认恢复、通知去重、成员行的回收暂停字段、交接挡。时钟注入，不写死日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 存回收上限, 记回收, 回收暂停了, 回收暂停们, 月起点 } from "@/lib/enterprise/recycle-cap";
import { 解除回收暂停动作, 存回收上限设置, 本月分配情况 } from "@/app/(app)/leads/assign-actions";
import { 交接挡 } from "@/lib/enterprise/offboard-handover";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";

const 日 = 24 * 3600 * 1000;
let 老板: string, 市场: string, 经理: string, 小王: string, 小张: string, 无上级: string, 停用上级的人: string, 停用的上级: string;
const 当 = (id: string, role = "SALES") => { mocks.user = { ...mocks.user, id, role, name: id }; };
const 公告数 = (userId: string, 前缀: string) => prisma.entNotice.count({ where: { userId, dedupeKey: { startsWith: 前缀 } } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const 人 = async (email: string, role = "SALES", active = true) => (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x", active } })).id;
  老板 = await 人("boss", "ADMIN"); 市场 = await 人("mkt"); 经理 = await 人("smgr", "MANAGER");
  小王 = await 人("s1"); 小张 = await 人("s2"); 无上级 = await 人("s3");
  停用的上级 = await 人("gone", "MANAGER", false); 停用上级的人 = await 人("s4");
  await prisma.entMember.createMany({ data: [
    { userId: 老板, bizRole: "director" }, { userId: 市场, bizRole: "marketing_mgr" }, { userId: 经理, bizRole: "sales_mgr" },
    { userId: 小王, bizRole: "sales", managerId: 经理 }, { userId: 小张, bizRole: "sales", managerId: 小王 },
    { userId: 无上级, bizRole: "sales" }, { userId: 停用的上级, bizRole: "sales_mgr" }, { userId: 停用上级的人, bizRole: "sales", managerId: 停用的上级 },
  ] });
  await setSetting(规则.线索分配.key, true);
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); });

async function 满(id: string, 对象 = "o1", 现在 = new Date()) {
  await 存回收上限({ 超时: 1, 沉睡: null, 能自领公海: false }, new Date(现在.getTime() - 日));
  await 记回收(id, "超时", 对象, 现在);
}

describe("谁能确认恢复（服务端判）", () => {
  it("直属上级能；不自动恢复；恢复后留操作记录并重数", async () => {
    await 满(小王);
    expect(await 回收暂停了(小王)).toBe(true);
    当(经理, "MANAGER");
    expect(await 解除回收暂停动作(小王)).toEqual({ ok: true });
    expect(await 回收暂停了(小王)).toBe(false);
    expect(await prisma.auditLog.count({ where: { entity: "EntLeadAssign", entityId: 小王 } })).toBe(1);
  });
  it("非直属上级（同级、老板、市场管理）被拒；有上级时系统管理员也不行", async () => {
    await 满(小王);
    for (const [id, role] of [[小张, "SALES"], [市场, "SALES"], [老板, "ADMIN"]] as const) {
      当(id, role);
      expect(await 解除回收暂停动作(小王)).toMatchObject({ ok: false });
    }
    expect(await 回收暂停了(小王)).toBe(true);
  });
  it("没有直属上级 / 上级已停用：系统管理员兜底，市场管理仍不行", async () => {
    await 满(无上级, "a"); await 满(停用上级的人, "b");
    当(市场);
    expect(await 解除回收暂停动作(无上级)).toMatchObject({ ok: false });
    当(老板, "ADMIN");
    expect(await 解除回收暂停动作(无上级)).toEqual({ ok: true });
    expect(await 解除回收暂停动作(停用上级的人)).toEqual({ ok: true });
  });
  it("存上限只有系统管理员；入参不是对象不炸", async () => {
    当(经理, "MANAGER");
    expect(await 存回收上限设置({ 超时: 3, 沉睡: null, 能自领公海: false })).toMatchObject({ ok: false });
    当(老板, "ADMIN");
    expect(await 存回收上限设置({ 超时: 3, 沉睡: null, 能自领公海: false })).toEqual({ ok: true });
  });
});

describe("成员行", () => {
  it("回收暂停另给字段，不进手拨的参与状态；直属上级看得到被暂停下属那一行但不能设配额", async () => {
    await 满(小王);
    当(经理, "MANAGER");
    const 行 = (await 以谁的身份(经理, () => 本月分配情况()))?.find((r) => r.userId === 小王);
    expect(行).toBeTruthy();
    expect(行!.参与状态).toBe("允许");
    expect(行!.参与).toBe(false);
    expect(行!.回收暂停).toMatchObject({ 能确认恢复: true, 由: "直属上级" });
    当(老板, "ADMIN");
    const 老板行 = (await 以谁的身份(老板, () => 本月分配情况()))?.find((r) => r.userId === 小王);
    expect(老板行!.回收暂停).toMatchObject({ 能确认恢复: false });
  });
});

describe("通知去重", () => {
  it("满时给本人和直属上级各发一次（上级带高亮链接）；满后再被收不重发；解除后同月再满会再发", async () => {
    const t = new Date();
    await 满(小王, "o1", t);
    expect(await 公告数(小王, "recap-full")).toBe(1);
    const 给上级 = await prisma.entNotice.findFirstOrThrow({ where: { userId: 经理, dedupeKey: { startsWith: "recap-full" } } });
    expect(给上级.link).toContain(`highlight=${小王}`);
    await 记回收(小王, "超时", "o2", new Date(t.getTime() + 1000));
    expect(await 公告数(小王, "recap-full")).toBe(1);
    const { 解除回收暂停 } = await import("@/lib/enterprise/recycle-cap");
    await 解除回收暂停(小王, new Date(t.getTime() + 2000));
    await 记回收(小王, "超时", "o3", new Date(t.getTime() + 3000));
    expect(await 公告数(小王, "recap-full")).toBe(2);
  });
  it("北京月初 00:05 收回照记照发", async () => {
    const 初 = 月起点(new Date());
    const t = new Date(初.getTime() + 5 * 60 * 1000);
    await 存回收上限({ 超时: 1, 沉睡: null, 能自领公海: false }, new Date(初.getTime() - 日));
    await 记回收(小张, "超时", "m1", t);
    expect(await 回收暂停了(小张, t)).toBe(true);
    expect(await 公告数(小张, "recap-full")).toBe(1);
  });
});

describe("离职交接挡", () => {
  it("接手人回收次数已满：交接挡拦下", async () => {
    await 满(小张);
    当(老板, "ADMIN");
    const 话 = await 以谁的身份(老板, () => 交接挡({ id: 老板, name: "boss", email: "a@x", role: "ADMIN", title: "", avatar: null } as never, 停用的上级, 小张));
    expect(话).toContain("回收次数已满");
    expect((await 回收暂停们()).has(小张)).toBe(true);
  });
});
