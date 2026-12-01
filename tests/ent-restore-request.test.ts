/**
 * E-593 第六件：输入已标无效客户的号码被拦下时「申请恢复这个客户」。
 * 系统管理员收到站内通知（字段齐）、24 小时防重复、号码没撞到无效客户时服务端拒、写操作日志、非系统管理员收不到、
 * 系统管理员恢复后给申请人回一条
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 申请恢复无效号码的客户, 恢复无效并重查 } from "@/app/(app)/customers/number-actions";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 申请话 } from "@/lib/enterprise/restore-request";

let 管: string, 管二: string, 停管: string, 销: string, 另: string, 客户id: string;
const 当 = (id: string, name: string, role: string) => { mocks.user = { ...mocks.user, id, name, role }; };
const 号 = "13900000199";

afterEach(() => { vi.unstubAllEnvs(); });
beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("business", { projectMode: true });
  管 = (await prisma.user.create({ data: { email: "boss", name: "老板", title: "", role: "ADMIN", password: "x" } })).id;
  管二 = (await prisma.user.create({ data: { email: "boss2", name: "老板二", title: "", role: "ADMIN", password: "x" } })).id;
  停管 = (await prisma.user.create({ data: { email: "boss3", name: "老板三", title: "", role: "ADMIN", password: "x", active: false } })).id;
  销 = (await prisma.user.create({ data: { email: "sale", name: "小销", title: "", role: "SALES", password: "x" } })).id;
  另 = (await prisma.user.create({ data: { email: "other", name: "小另", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.createMany({ data: [{ userId: 管, bizRole: "director" }, { userId: 管二, bizRole: "director" }, { userId: 销, bizRole: "sales" }, { userId: 另, bizRole: "sales" }] });
  const c = await prisma.customer.create({ data: { name: "无效客户甲", phone: "", followStatus: "待跟进", decisionStatus: "了解中", salesOwnerId: 另, poolInvalidAt: new Date() } });
  await prisma.contact.create({ data: { customerId: c.id, name: "", phone: 号, isPrimary: true } });
  await prisma.customerPool.create({ data: { customerId: c.id, userId: 另 } });
  客户id = c.id;
});

describe("申请恢复无效号码的客户", () => {
  it("销售点申请：每位在岗系统管理员收到一条通知（客户号、客户名、申请人、时刻、链接），记操作日志", async () => {
    当(销, "小销", "SALES");
    const r = await 申请恢复无效号码的客户("手机号", 号);
    await 等通知推完();
    expect(r).toEqual({ ok: true, 提示: 申请话.已发 });
    const 条们 = await prisma.entNotice.findMany({ where: { kind: "申请恢复" } });
    expect(条们.map((n) => n.userId).sort()).toEqual([管, 管二].sort());
    const n = 条们[0];
    expect(n.title).toContain("小销");
    expect(n.title).toContain("无效客户甲");
    expect(n.body).toMatch(/客户号 NO\.\d+|客户号 #?\S+/);
    expect(n.body).toContain("申请人 小销");
    expect(n.body).toMatch(/申请时刻 \d+ 月 \d+ 日 \d\d:\d\d/);
    expect(n.link).toBe(`/customers/${客户id}`);
    const 日志 = await prisma.auditLog.findMany({ where: { action: "restore-request" } });
    expect(日志).toHaveLength(1);
    expect(日志[0]).toMatchObject({ userId: 销, userName: "小销", entityId: 客户id });
    // 客户本身没被动
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 客户id } })).poolInvalidAt).not.toBeNull();
  });

  it("非系统管理员（销售、另一位销售）收不到；停用的系统管理员也不收", async () => {
    当(销, "小销", "SALES");
    await 申请恢复无效号码的客户("手机号", 号);
    const 收 = (await prisma.entNotice.findMany({ where: { kind: "申请恢复" } })).map((n) => n.userId);
    expect(收).not.toContain(销);
    expect(收).not.toContain(另);
    expect(收).not.toContain(停管);
  });

  it("24 小时内同一人同一客户只发一次，再点说已申请过；别的人照发；过了 24 小时可再发", async () => {
    当(销, "小销", "SALES");
    await 申请恢复无效号码的客户("手机号", 号);
    expect(await 申请恢复无效号码的客户("手机号", 号)).toEqual({ ok: true, 已申请过: true, 提示: 申请话.已申请过 });
    expect(await prisma.entNotice.count({ where: { kind: "申请恢复" } })).toBe(2);
    expect(await prisma.auditLog.count({ where: { action: "restore-request" } })).toBe(1);
    当(另, "小另", "SALES");
    expect(await 申请恢复无效号码的客户("手机号", 号)).toMatchObject({ ok: true, 提示: 申请话.已发 });
    expect(await prisma.entNotice.count({ where: { kind: "申请恢复" } })).toBe(4);
    // 把 小销 那条日志挪到 25 小时前：再点又能发
    await prisma.auditLog.updateMany({ where: { action: "restore-request", userId: 销 }, data: { at: new Date(Date.now() - 25 * 3600_000) } });
    await prisma.entNotice.deleteMany({ where: { kind: "申请恢复" } }); // 通知的分钟键只挡同一刻的连点，测试里不隔 25 小时，清掉旧条
    当(销, "小销", "SALES");
    expect(await 申请恢复无效号码的客户("手机号", 号)).toMatchObject({ ok: true, 提示: 申请话.已发 });
  });

  it("同一刻连点两次（并发）：只发一次", async () => {
    当(销, "小销", "SALES");
    const [a, b] = await Promise.all([申请恢复无效号码的客户("手机号", 号), 申请恢复无效号码的客户("手机号", 号)]);
    expect([a, b].filter((x) => x.ok && !x.已申请过)).toHaveLength(1);
    expect(await prisma.entNotice.count({ where: { kind: "申请恢复" } })).toBe(2);
    expect(await prisma.auditLog.count({ where: { action: "restore-request" } })).toBe(1);
  });

  it("号码没撞到无效客户：服务端不发（客户已恢复 / 号码没人用 / 格式错）", async () => {
    当(销, "小销", "SALES");
    expect(await 申请恢复无效号码的客户("手机号", "13900009999")).toMatchObject({ ok: true, 已不在: true, 提示: 申请话.不是无效 });
    expect(await 申请恢复无效号码的客户("手机号", "123")).toMatchObject({ ok: false });
    await prisma.customer.update({ where: { id: 客户id }, data: { poolInvalidAt: null } });
    expect(await 申请恢复无效号码的客户("手机号", 号)).toMatchObject({ ok: true, 已不在: true });
    // 撞的是没进公海的普通客户：同样不发
    await prisma.customerPool.deleteMany({ where: { customerId: 客户id } });
    await prisma.customer.update({ where: { id: 客户id }, data: { poolInvalidAt: new Date() } });
    expect(await 申请恢复无效号码的客户("手机号", 号)).toMatchObject({ ok: true, 已不在: true });
    expect(await prisma.entNotice.count({ where: { kind: "申请恢复" } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: "restore-request" } })).toBe(0);
  });

  it("系统管理员自己点：不发（他直接恢复）", async () => {
    当(管, "老板", "ADMIN");
    expect(await 申请恢复无效号码的客户("手机号", 号)).toMatchObject({ ok: false, error: 申请话.能自己恢复 });
    expect(await prisma.entNotice.count({ where: { kind: "申请恢复" } })).toBe(0);
  });

  it("没有在岗系统管理员：说没人可通知、不记日志", async () => {
    await prisma.user.updateMany({ where: { id: { in: [管, 管二] } }, data: { active: false } });
    忘掉企业版范围();
    当(销, "小销", "SALES");
    expect(await 申请恢复无效号码的客户("手机号", 号)).toMatchObject({ ok: false, error: 申请话.没人可通知 });
    expect(await prisma.auditLog.count({ where: { action: "restore-request" } })).toBe(0);
  });
});

describe("恢复后回给申请人", () => {
  it("系统管理员恢复：申请过的人收到「你申请恢复的客户 NO.xxx 已恢复」，没申请的人不收；再恢复不重复回", async () => {
    当(销, "小销", "SALES");
    await 申请恢复无效号码的客户("手机号", 号);
    当(管, "老板", "ADMIN");
    expect(await 恢复无效并重查("手机号", 号)).toMatchObject({ ok: true });
    await 等通知推完();
    const 回 = await prisma.entNotice.findMany({ where: { kind: "恢复回执" } });
    expect(回).toHaveLength(1);
    expect(回[0].userId).toBe(销);
    expect(回[0].title).toMatch(/^你申请恢复的客户 \S+ 已恢复$/);
    // 重新标无效、另一位管理员再恢复：同一次申请不重复回
    await prisma.customer.update({ where: { id: 客户id }, data: { poolInvalidAt: new Date() } });
    当(管二, "老板二", "ADMIN");
    await 恢复无效并重查("手机号", 号);
    expect(await prisma.entNotice.count({ where: { kind: "恢复回执" } })).toBe(1);
  });

  it("超过 30 天的申请不回", async () => {
    当(销, "小销", "SALES");
    await 申请恢复无效号码的客户("手机号", 号);
    await prisma.auditLog.updateMany({ where: { action: "restore-request" }, data: { at: new Date(Date.now() - 31 * 24 * 3600_000) } });
    当(管, "老板", "ADMIN");
    await 恢复无效并重查("手机号", 号);
    expect(await prisma.entNotice.count({ where: { kind: "恢复回执" } })).toBe(0);
  });
});
