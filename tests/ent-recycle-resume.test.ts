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
import { 解除回收暂停动作, 存回收上限设置, 本月分配情况, 读回收暂停区 } from "@/app/(app)/leads/assign-actions";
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

describe("M-公海-78 谁能确认恢复（服务端判）", () => {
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
    for (const 坏 of [null, undefined, "x", 7, []]) {
      await expect(存回收上限设置(坏 as never)).resolves.toMatchObject({ ok: false });
    }
  });
});

describe("规则「线索分配」关着：暂停照样生效，设置块和确认恢复入口不能跟着关（二审必改 1）", () => {
  beforeEach(async () => { await setSetting(规则.线索分配.key, false); invalidateSettingsCache(); });
  it("本月分配情况 = null，但 读回收暂停区 照给设置块；直属上级只看到自己能恢复的下属，点确认恢复能恢复", async () => {
    await 满(小王, "a"); await 满(无上级, "b");
    当(经理, "MANAGER");
    expect(await 以谁的身份(经理, () => 本月分配情况())).toBeNull();
    const 区 = await 以谁的身份(经理, () => 读回收暂停区());
    expect(区.设置).toMatchObject({ 超时: 1, 能改: false });
    expect(区.暂停们.map((m) => m.userId)).toEqual([小王]);
    expect(区.暂停们[0]).toMatchObject({ 能确认恢复: true, 由: "直属上级", name: "s1" });
    expect(await 解除回收暂停动作(小王)).toEqual({ ok: true });
    expect((await 以谁的身份(经理, () => 读回收暂停区())).暂停们).toEqual([]);
    expect(await 回收暂停了(小王)).toBe(false);
  });
  it("系统管理员看全部被暂停的：没上级的能恢复，有上级的灰着写等直属上级；设置块能改；销售看不到别人", async () => {
    await 满(小王, "a"); await 满(无上级, "b");
    当(老板, "ADMIN");
    const 区 = await 以谁的身份(老板, () => 读回收暂停区());
    expect(区.设置.能改).toBe(true);
    const 按人 = new Map(区.暂停们.map((m) => [m.userId, m]));
    expect(按人.get(无上级)).toMatchObject({ 能确认恢复: true, 由: "系统管理员" });
    expect(按人.get(小王)).toMatchObject({ 能确认恢复: false, 由: "直属上级" });
    expect(await 解除回收暂停动作(无上级)).toEqual({ ok: true });
    当(小张);
    expect((await 以谁的身份(小张, () => 读回收暂停区())).暂停们).toEqual([]);
  });
  it("已停用的人不列", async () => {
    await 满(小王, "a"); await 满(无上级, "b");
    await prisma.user.update({ where: { id: 无上级 }, data: { active: false } });
    当(老板, "ADMIN");
    expect((await 以谁的身份(老板, () => 读回收暂停区())).暂停们.map((m) => m.userId)).toEqual([小王]);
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
  it("这一次之前已经是暂停状态的（上月满了一直停着）：本月再被收回不发「差一次」也不发「已满」", async () => {
    const 初 = 月起点(new Date());
    const 上月 = new Date(初.getTime() - 3 * 日);
    await 存回收上限({ 超时: 2, 沉睡: null, 能自领公海: false }, new Date(上月.getTime() - 日));
    await 记回收(小王, "超时", "p1", new Date(上月.getTime() - 1000));
    await 记回收(小王, "超时", "p2", 上月);
    expect(await 公告数(小王, "recap-full")).toBe(1);
    expect(await 回收暂停了(小王, 上月)).toBe(true);
    const 差一次前 = await 公告数(小王, "recap-near"); // 上月第 1 次时发过一条（那时还没暂停）
    expect(差一次前).toBe(1);
    await 记回收(小王, "超时", "p3", new Date(初.getTime() + 日));
    await 记回收(小王, "超时", "p4", new Date(初.getTime() + 2 * 日));
    expect(await 公告数(小王, "recap-near")).toBe(差一次前);
    expect(await 公告数(小王, "recap-full")).toBe(1);
    expect(await 公告数(经理, "recap-full")).toBe(1);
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
