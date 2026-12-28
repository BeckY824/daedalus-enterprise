/**
 * E-593 第六件：输入已标无效客户的号码被拦下时「申请恢复这个客户」。
 * 系统管理员收到站内通知（字段齐）、24 小时防重复、号码没撞到无效客户时服务端拒、写操作日志、非系统管理员收不到、
 * 系统管理员恢复后给申请人回一条
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "SALES", title: "", avatar: null }, 查完可恢复后: null as null | (() => Promise<void>) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/dedupe-claim", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/dedupe-claim")>();
  return { ...m, 查重可恢复: async (...a: Parameters<typeof m.查重可恢复>) => { const r = await m.查重可恢复(...a); await mocks.查完可恢复后?.(); return r; } };
});
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 回收站副手键 } from "@/lib/enterprise/org";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
// 排在动作文件前面：消息现况和本模块互相引用，从动作那头先进来的话，本模块拿到的是没打桩的「查重可恢复」
import { 申请话, 默认驳回理由, 有待驳回申请 } from "@/lib/enterprise/restore-request";
import * as 号码动作 from "@/app/(app)/customers/number-actions";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 看全部 } from "@/lib/team-scope";
import { 规则 } from "@/lib/enterprise/rules";
import * as 通知动作 from "@/app/(app)/notice-actions";
import { 恢复有效客户, 标无效客户 } from "@/app/(app)/pool/actions";

let 管: string, 管二: string, 停管: string, 销: string, 另: string, 客户id: string;
const 当 = (id: string, name: string, role: string) => { mocks.user = { ...mocks.user, id, name, role }; };
const 号 = "13900000199";
const 几时前 = (时: number) => new Date(Date.now() - 时 * 3600_000);
const { 申请恢复无效号码的客户, 恢复无效并重查, 查号码 } = 号码动作;
const { 驳回恢复申请, 读我的通知 } = 通知动作;

afterEach(() => { mocks.查完可恢复后 = null; vi.unstubAllEnvs(); });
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
    await prisma.auditLog.updateMany({ where: { action: "restore-request", userId: 销 }, data: { at: 几时前(25) } });
    await prisma.entNotice.deleteMany({ where: { kind: "申请恢复" } }); // 通知的分钟键只挡同一刻的连点，测试里不隔 25 小时，清掉旧条
    当(销, "小销", "SALES");
    expect(await 申请恢复无效号码的客户("手机号", 号)).toMatchObject({ ok: true, 提示: 申请话.已发 });
  });

  it("跨分钟连点：通知键按 24 小时段，操作日志没挡住时也只发一次", async () => {
    当(销, "小销", "SALES");
    await 申请恢复无效号码的客户("手机号", 号);
    await prisma.auditLog.deleteMany({ where: { action: "restore-request" } }); // 日志那道关不在，只剩通知键
    expect(await 申请恢复无效号码的客户("手机号", 号)).toEqual({ ok: true, 已申请过: true, 提示: 申请话.已申请过 });
    expect(await prisma.entNotice.count({ where: { kind: "申请恢复" } })).toBe(2);
  });

  it("通知全部发送失败：不误报「已申请过」，不记日志，修好后再点能发", async () => {
    当(销, "小销", "SALES");
    const spy = vi.spyOn(prisma.entNotice, "upsert").mockRejectedValue(new Error("db down"));
    const r = await 申请恢复无效号码的客户("手机号", 号);
    spy.mockRestore();
    expect(r).toEqual({ ok: false, error: 申请话.没发出去 });
    expect(await prisma.auditLog.count({ where: { action: "restore-request" } })).toBe(0);
    expect(await 申请恢复无效号码的客户("手机号", 号)).toMatchObject({ ok: true, 提示: 申请话.已发 });
  });

  it("同一刻连点两次（并发）：只发一次", async () => {
    当(销, "小销", "SALES");
    const [a, b] = await Promise.all([申请恢复无效号码的客户("手机号", 号), 申请恢复无效号码的客户("手机号", 号)]);
    expect([a, b].filter((x) => x.ok && !x.已申请过)).toHaveLength(1);
    expect(await prisma.entNotice.count({ where: { kind: "申请恢复" } })).toBe(2);
    expect(await prisma.auditLog.count({ where: { action: "restore-request" } })).toBe(1);
  });

  it("跨分钟连点（窗口之间日志还没写）：通知键按 24 小时段，不会因换了分钟再发一遍", async () => {
    当(销, "小销", "SALES");
    await 申请恢复无效号码的客户("手机号", 号);
    const 键们 = (await prisma.entNotice.findMany({ where: { kind: "申请恢复" }, select: { dedupeKey: true } })).map((n) => n.dedupeKey);
    expect(new Set(键们).size).toBe(1);
    expect(键们[0]).toBe(`restore-request:${客户id}:${销}:${Math.floor(Date.now() / (24 * 3600_000))}`);
  });

  it("通知一条都没记上（不是重复）：说没发出去让再点，不说已申请过、不记日志", async () => {
    当(销, "小销", "SALES");
    const 坏 = vi.spyOn(prisma.entNotice, "upsert").mockRejectedValue(new Error("db busy"));
    const 警 = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const r = await 申请恢复无效号码的客户("手机号", 号);
      expect(r).toMatchObject({ ok: false });
      expect(r).not.toHaveProperty("已申请过");
      expect(await prisma.auditLog.count({ where: { action: "restore-request" } })).toBe(0);
    } finally { 坏.mockRestore(); 警.mockRestore(); }
    // 恢复后再点能发
    expect(await 申请恢复无效号码的客户("手机号", 号)).toMatchObject({ ok: true, 提示: 申请话.已发 });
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

  it("[T-0856] 申请走到一半客户被别人恢复：说已不是无效，不说「恢复后会告诉你」，不给管理员发、不记日志", async () => {
    当(销, "小销", "SALES");
    // 卡在「查完能不能自己恢复」和「重新取客户」之间：别人把客户恢复了
    mocks.查完可恢复后 = async () => { await 看全部(() => prisma.customer.update({ where: { id: 客户id }, data: { poolInvalidAt: null } })); };
    const r = await 申请恢复无效号码的客户("手机号", 号);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 客户id } })).poolInvalidAt).toBeNull(); // 桩真的插进去了
    expect(r).toEqual({ ok: true, 已不在: true, 提示: 申请话.不是无效 });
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

  it("同一人隔了 24 小时又申请两次：恢复只回一条", async () => {
    当(销, "小销", "SALES");
    await 申请恢复无效号码的客户("手机号", 号);
    await prisma.auditLog.updateMany({ where: { action: "restore-request" }, data: { at: 几时前(25) } });
    await prisma.entNotice.deleteMany({ where: { kind: "申请恢复" } });
    await 申请恢复无效号码的客户("手机号", 号);
    expect(await prisma.auditLog.count({ where: { action: "restore-request" } })).toBe(2);
    当(管, "老板", "ADMIN");
    await 恢复无效并重查("手机号", 号);
    await 等通知推完();
    expect(await prisma.entNotice.count({ where: { kind: "恢复回执", userId: 销 } })).toBe(1);
  });

  it("公海页「恢复」也回执：申请过的人收到一条，没申请的不收", async () => {
    当(销, "小销", "SALES");
    await 申请恢复无效号码的客户("手机号", 号);
    当(管, "老板", "ADMIN");
    expect(await 恢复有效客户([客户id])).toMatchObject({ ok: true, updated: 1 });
    await 等通知推完();
    const 回 = await prisma.entNotice.findMany({ where: { kind: "恢复回执" } });
    expect(回).toHaveLength(1);
    expect(回[0].userId).toBe(销);
    expect(回[0].title).toMatch(/^你申请恢复的客户 \S+ 已恢复$/);
  });

  it("超过 30 天的申请不回", async () => {
    当(销, "小销", "SALES");
    await 申请恢复无效号码的客户("手机号", 号);
    await prisma.auditLog.updateMany({ where: { action: "restore-request" }, data: { at: 几时前(31 * 24) } });
    当(管, "老板", "ADMIN");
    await 恢复无效并重查("手机号", 号);
    expect(await prisma.entNotice.count({ where: { kind: "恢复回执" } })).toBe(0);
  });
});

describe("驳回恢复申请（E-599 二）", () => {
  const 申请 = async () => { 当(销, "小销", "SALES"); await 申请恢复无效号码的客户("手机号", 号); };

  it("系统管理员驳回：申请人收到「未恢复」通知（带理由、驳回人），记日志；客户仍无效", async () => {
    await 申请();
    当(管, "老板", "ADMIN");
    expect(await 驳回恢复申请(客户id, 默认驳回理由)).toMatchObject({ ok: true });
    await 等通知推完();
    const 条们 = await prisma.entNotice.findMany({ where: { kind: "驳回恢复" } });
    expect(条们).toHaveLength(1);
    expect(条们[0].userId).toBe(销);
    expect(条们[0].title).toMatch(/^你申请恢复的客户 \S+ 未恢复$/);
    expect(条们[0].body).toBe(`${默认驳回理由}（驳回人 老板）`);
    const 日志 = await prisma.auditLog.findMany({ where: { action: "restore-reject" } });
    expect(日志).toHaveLength(1);
    expect(日志[0]).toMatchObject({ userId: 管, entityId: 客户id });
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 客户id } })).poolInvalidAt).not.toBeNull();
  });

  it("非接收人不能驳回：销售、没设业务角色的、停用的系统管理员", async () => {
    await 申请();
    当(销, "小销", "SALES");
    expect(await 驳回恢复申请(客户id, "不行")).toMatchObject({ ok: false });
    当(另, "小另", "SALES");
    expect(await 驳回恢复申请(客户id, "不行")).toMatchObject({ ok: false });
    当(停管, "老板三", "ADMIN");
    expect(await 驳回恢复申请(客户id, "不行")).toMatchObject({ ok: false });
    expect(await prisma.entNotice.count({ where: { kind: "驳回恢复" } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: "restore-reject" } })).toBe(0);
  });

  it("理由必填：空、全空格、超长都拒", async () => {
    await 申请();
    当(管, "老板", "ADMIN");
    expect(await 驳回恢复申请(客户id, "")).toMatchObject({ ok: false, error: "请写一句驳回理由" });
    expect(await 驳回恢复申请(客户id, "   ")).toMatchObject({ ok: false });
    expect(await 驳回恢复申请(客户id, "字".repeat(201))).toMatchObject({ ok: false });
    expect(await prisma.entNotice.count({ where: { kind: "驳回恢复" } })).toBe(0);
  });

  it("选「其他」自写理由：通知正文不带「其他：」；只选其他没写算没写", async () => {
    await 申请();
    当(管, "老板", "ADMIN");
    expect(await 驳回恢复申请(客户id, "其他：")).toMatchObject({ ok: false, error: "请写一句驳回理由" });
    expect(await 驳回恢复申请(客户id, "其他：同行留的号")).toMatchObject({ ok: true });
    await 等通知推完();
    const 条 = await prisma.entNotice.findFirstOrThrow({ where: { kind: "驳回恢复" } });
    expect(条.body).toBe("同行留的号（驳回人 老板）");
  });

  it("驳回通知已发、日志没写成：这条申请也不再算待处理", async () => {
    await 申请();
    当(管, "老板", "ADMIN");
    expect(await 驳回恢复申请(客户id, "理由甲")).toMatchObject({ ok: true });
    await prisma.auditLog.deleteMany({ where: { action: "restore-reject" } });
    expect(await 有待驳回申请(客户id)).toBe(false);
  });

  it("只通知一次：重复点、并发点只生效一次", async () => {
    await 申请();
    当(管, "老板", "ADMIN");
    const [a, b] = await Promise.all([驳回恢复申请(客户id, "理由甲"), 驳回恢复申请(客户id, "理由甲")]);
    expect([a, b].filter((x) => x.ok && !x.已处理)).toHaveLength(1);
    当(管二, "老板二", "ADMIN");
    expect(await 驳回恢复申请(客户id, "理由乙")).toMatchObject({ ok: true, 已处理: true });
    expect(await prisma.entNotice.count({ where: { kind: "驳回恢复" } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { action: "restore-reject" } })).toBe(1);
  });

  it("互斥：已恢复的不能再驳回；已驳回的申请，之后客户被恢复也不再收「已恢复」回执", async () => {
    await 申请();
    当(管, "老板", "ADMIN");
    await 恢复无效并重查("手机号", 号);
    expect(await 驳回恢复申请(客户id, "晚了")).toMatchObject({ ok: false });
    expect(await prisma.entNotice.count({ where: { kind: "驳回恢复" } })).toBe(0);
    // 另一条申请先驳回、客户被恢复：这条申请不回执
    await prisma.entNotice.deleteMany({});
    await prisma.auditLog.deleteMany({ where: { action: "restore-request" } });
    await prisma.customer.update({ where: { id: 客户id }, data: { poolInvalidAt: new Date() } });
    await 申请();
    当(管, "老板", "ADMIN");
    await 驳回恢复申请(客户id, "不予恢复");
    await 恢复无效并重查("手机号", 号);
    expect(await prisma.entNotice.count({ where: { kind: "恢复回执" } })).toBe(0);
  });

  it("同一人两次申请：驳回只发他一条「未恢复」，两次申请都算处理过", async () => {
    当(销, "小销", "SALES");
    await 申请恢复无效号码的客户("手机号", 号);
    await prisma.auditLog.updateMany({ where: { action: "restore-request" }, data: { at: 几时前(25) } });
    await prisma.entNotice.deleteMany({ where: { kind: "申请恢复" } });
    await 申请恢复无效号码的客户("手机号", 号);
    当(管, "老板", "ADMIN");
    expect(await 驳回恢复申请(客户id, 默认驳回理由)).toMatchObject({ ok: true });
    expect(await prisma.entNotice.count({ where: { kind: "驳回恢复", userId: 销 } })).toBe(1);
    expect(await 有待驳回申请(客户id)).toBe(false);
  });

  it("[P-公海-37] 驳回后同一人再点申请：说已被驳回，不再发给管理员", async () => {
    await 申请();
    当(管, "老板", "ADMIN");
    await 驳回恢复申请(客户id, "不予恢复");
    const 前 = await prisma.entNotice.count({ where: { kind: "申请恢复" } });
    当(销, "小销", "SALES");
    expect(await 申请恢复无效号码的客户("手机号", 号)).toMatchObject({ ok: true, 已申请过: true, 提示: 申请话.已驳回 });
    expect(await prisma.entNotice.count({ where: { kind: "申请恢复" } })).toBe(前);
  });

  it("没有待处理申请：不发、不记日志", async () => {
    当(管, "老板", "ADMIN");
    expect(await 驳回恢复申请(客户id, "没人申请")).toMatchObject({ ok: true, 已处理: true });
    expect(await prisma.auditLog.count({ where: { action: "restore-reject" } })).toBe(0);
  });

  it("铃铛里「驳回」只给接收人、且客户仍无效申请还在等：驳回后消失", async () => {
    await 申请();
    当(管, "老板", "ADMIN");
    expect((await 读我的通知()).行们.find((r) => r.kind === "申请恢复")?.驳回客户).toBe(客户id);
    当(销, "小销", "SALES");
    expect((await 读我的通知()).行们.some((r) => r.驳回客户)).toBe(false);
    当(管, "老板", "ADMIN");
    await 驳回恢复申请(客户id, "不予恢复");
    expect((await 读我的通知()).行们.find((r) => r.kind === "申请恢复")?.驳回客户).toBeUndefined();
  });
});

describe("T-0856 设了业务线的回收站副手撞上别线的无效客户", () => {
  let 副: string;
  const 客户线 = (bizLine: string) => prisma.customer.update({ where: { id: 客户id }, data: { bizLine } });
  beforeEach(async () => {
    副 = (await prisma.user.create({ data: { email: "deputy", name: "小副", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: 副, bizRole: "sales_mgr", line: "内贸" } });
    await setSetting(回收站副手键, [副]);
    invalidateSettingsCache();
    忘掉企业版范围();
  });

  it("别线：查重不摆恢复键；能申请，系统管理员收到待办、恢复后副手收到回执", async () => {
    await 客户线("外贸");
    当(副, "小副", "SALES");
    const 查 = await 查号码("手机号", 号);
    expect(查).toMatchObject({ ok: true, 已标无效: true });
    expect(查).not.toHaveProperty("可恢复");
    // 直接恢复照旧按业务线拦（P-公海-07）
    expect(await 恢复有效客户([客户id])).toMatchObject({ ok: false });
    expect(await 申请恢复无效号码的客户("手机号", 号)).toEqual({ ok: true, 提示: 申请话.已发 });
    当(管, "老板", "ADMIN");
    expect((await 读我的通知()).行们.find((r) => r.kind === "申请恢复")?.驳回客户).toBe(客户id);
    expect(await 恢复无效并重查("手机号", 号)).toMatchObject({ ok: true });
    await 等通知推完();
    expect(await prisma.entNotice.count({ where: { kind: "恢复回执", userId: 副 } })).toBe(1);
  });

  it("本线：照旧自己恢复，不发申请", async () => {
    await 客户线("内贸");
    当(副, "小副", "SALES");
    expect(await 查号码("手机号", 号)).toMatchObject({ 可恢复: true });
    expect(await 申请恢复无效号码的客户("手机号", 号)).toMatchObject({ ok: false, error: 申请话.能自己恢复 });
    expect(await prisma.entNotice.count({ where: { kind: "申请恢复" } })).toBe(0);
    expect(await 恢复无效并重查("手机号", 号)).toMatchObject({ ok: true });
  });
});

describe("T-0856 办结后 24 小时内客户又被标无效，同一人再申请", () => {
  const 申请 = () => { 当(销, "小销", "SALES"); return 申请恢复无效号码的客户("手机号", 号); };
  /** 系统管理员恢复，再走真实动作重新标无效 */
  const 恢复再标 = async () => {
    当(管, "老板", "ADMIN");
    expect(await 恢复无效并重查("手机号", 号)).toMatchObject({ ok: true });
    expect(await 标无效客户([客户id])).toMatchObject({ ok: true, updated: 1 });
  };
  const 待办 = () => prisma.entNotice.count({ where: { kind: "申请恢复", userId: 管 } });
  beforeEach(async () => {
    // 客户是申请之前就标的无效：用最早的时刻，不取真实今天
    await prisma.customer.update({ where: { id: 客户id }, data: { poolInvalidAt: new Date(0) } });
  });

  it("恢复过又标无效：审批人有新待办、能驳回；这一轮里再点仍只发一次", async () => {
    await 申请();
    await 恢复再标();
    expect(await 申请()).toEqual({ ok: true, 提示: 申请话.已发 });
    expect(await 待办()).toBe(2);
    expect(await 有待驳回申请(客户id)).toBe(true);
    expect(await 申请()).toEqual({ ok: true, 已申请过: true, 提示: 申请话.已申请过 });
    expect(await 待办()).toBe(2);
    当(管, "老板", "ADMIN");
    expect(await 驳回恢复申请(客户id, "不予恢复")).toMatchObject({ ok: true });
    await 等通知推完();
    expect(await prisma.entNotice.count({ where: { kind: "驳回恢复", userId: 销 } })).toBe(1);
  });

  it("先被驳回、后来恢复了又标无效：不再说上次的「已驳回」，照常发", async () => {
    await 申请();
    当(管, "老板", "ADMIN");
    await 驳回恢复申请(客户id, "不予恢复");
    await 恢复再标();
    expect(await 申请()).toEqual({ ok: true, 提示: 申请话.已发 });
    expect(await 待办()).toBe(2);
  });

  it("又标无效后同一刻连点两次：只发一次", async () => {
    await 申请();
    await 恢复再标();
    当(销, "小销", "SALES");
    const 们 = await Promise.all([申请恢复无效号码的客户("手机号", 号), 申请恢复无效号码的客户("手机号", 号)]);
    expect(们.filter((x) => x.ok && !x.已申请过)).toHaveLength(1);
    expect(await 待办()).toBe(2);
  });
});

/** 正式环境的样子：开着「按组织架构看客户」，操作日志各人只读得到自己写的。驳回日志是管理员写的、申请日志是申请人写的，两边要互相认得 */
describe("开着按组织看客户：申请、驳回、恢复互相认得（T-0856 尾巴）", () => {
  // 可见范围按请求里的人算：每个动作都以 当() 那位的身份跑，和真请求一样
  const 本人跑 = <A extends unknown[], R>(f: (...a: A) => Promise<R>) => (...a: A) => 以谁的身份(mocks.user.id, async () => await f(...a));
  const 申请恢复无效号码的客户 = 本人跑(号码动作.申请恢复无效号码的客户), 恢复无效并重查 = 本人跑(号码动作.恢复无效并重查);
  const 驳回恢复申请 = 本人跑(通知动作.驳回恢复申请), 读我的通知 = 本人跑(通知动作.读我的通知), 标无效 = 本人跑(标无效客户);
  const 我读到的驳回日志 = 本人跑(() => prisma.auditLog.count({ where: { action: "restore-reject" } }));
  const 申请 = (谁 = 销, 名 = "小销") => { 当(谁, 名, "SALES"); return 申请恢复无效号码的客户("手机号", 号); };
  const 铃铛申请们 = async () => { 当(管, "老板", "ADMIN"); return (await 读我的通知()).行们.filter((r) => r.kind === "申请恢复"); };
  beforeEach(async () => {
    await prisma.customer.update({ where: { id: 客户id }, data: { poolInvalidAt: new Date(0) } });
    await setSetting(规则.按组织看客户.key, true);
    invalidateSettingsCache();
    忘掉企业版范围();
  });

  it("驳回后申请人再点：说已被驳回；另有别人也申请、恢复过又重标，都按他最近那次说", async () => {
    expect(await 申请()).toEqual({ ok: true, 提示: 申请话.已发 });
    expect(await 申请()).toEqual({ ok: true, 已申请过: true, 提示: 申请话.已申请过 });
    当(管, "老板", "ADMIN");
    expect(await 驳回恢复申请(客户id, "不予恢复")).toMatchObject({ ok: true });
    // 前提：申请人自己读不到管理员写的那行驳回日志
    当(销, "小销", "SALES");
    expect(await 我读到的驳回日志()).toBe(0);
    expect(await 申请()).toEqual({ ok: true, 已申请过: true, 提示: 申请话.已驳回 });
    expect(await 申请(另, "小另")).toEqual({ ok: true, 提示: 申请话.已发 });
    expect(await 申请(另, "小另")).toMatchObject({ 提示: 申请话.已申请过 });
    expect(await 申请()).toMatchObject({ 提示: 申请话.已驳回 });
    expect(await 铃铛申请们()).toHaveLength(2);
    当(管, "老板", "ADMIN");
    expect(await 恢复无效并重查("手机号", 号)).toMatchObject({ ok: true });
    expect(await 标无效([客户id])).toMatchObject({ ok: true, updated: 1 });
    expect(await 申请()).toEqual({ ok: true, 提示: 申请话.已发 });
    expect(await 申请()).toMatchObject({ 提示: 申请话.已申请过 });
  });

  it("[P-公海-37] 回收站副手恢复：申请人照样收到「已恢复」", async () => {
    const 副 = (await prisma.user.create({ data: { email: "deputy", name: "小副", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: 副, bizRole: "sales_mgr" } });
    await setSetting(回收站副手键, [副]);
    invalidateSettingsCache();
    忘掉企业版范围();
    await 申请();
    当(副, "小副", "SALES");
    expect(await 恢复无效并重查("手机号", 号)).toMatchObject({ ok: true });
    await 等通知推完();
    expect(await prisma.entNotice.count({ where: { kind: "恢复回执", userId: 销 } })).toBe(1);
  });

  it("铃铛里办结的旧申请不摆「驳回」；停在旧列表上点旧条，不会驳回到新申请", async () => {
    await 申请();
    const [旧] = await 铃铛申请们();
    expect(旧.驳回客户).toBe(客户id);
    await 恢复无效并重查("手机号", 号);
    await 标无效([客户id]);
    await 申请();
    const 们 = await 铃铛申请们();
    expect(们).toHaveLength(2);
    const 新 = 们.find((r) => r.id !== 旧.id)!;
    expect(们.find((r) => r.id === 旧.id)?.驳回客户).toBeUndefined();
    expect(新.驳回客户).toBe(客户id);
    expect(await 驳回恢复申请(客户id, "点了旧的", 旧.id)).toMatchObject({ ok: false });
    expect(await prisma.entNotice.count({ where: { kind: "驳回恢复" } })).toBe(0);
    expect(await 驳回恢复申请(客户id, "点了新的", 新.id)).toMatchObject({ ok: true });
    expect(await prisma.entNotice.count({ where: { kind: "驳回恢复", userId: 销 } })).toBe(1);
  });

  it("先驳回一位、另一位再申请：重开铃铛只有后一条有「驳回」", async () => {
    await 申请();
    当(管, "老板", "ADMIN");
    await 驳回恢复申请(客户id, "不予恢复");
    await 申请(另, "小另");
    const 们 = await 铃铛申请们();
    expect(们.filter((r) => r.驳回客户).map((r) => r.title.startsWith("小另"))).toEqual([true]);
  });

  /** 把已有的申请整个挪到 天 天前（通知、日志、驳回日志；通知键里的 24 小时段一起换），等于那天申请的 */
  const 挪到几天前 = async (天: number) => {
    const 时 = 几时前(天 * 24);
    await prisma.auditLog.updateMany({ where: { action: { in: ["restore-request", "restore-reject"] } }, data: { at: 时 } });
    for (const n of await prisma.entNotice.findMany({ where: { kind: "申请恢复" } })) {
      await prisma.entNotice.update({ where: { id: n.id }, data: { createdAt: 时, dedupeKey: `restore-request:${客户id}:${销}:${Math.floor(时.getTime() / 86_400_000)}` } });
    }
  };

  it.each([["已被驳回", true], ["一直没人办", false]])("[T-0946] [P-公海-37] 超过 30 天的旧申请（%s），同一人又申请：只有新的那条有「驳回」，点旧条驳不到新申请", async (_名, 驳过) => {
    await 申请();
    const [旧] = await 铃铛申请们();
    if (驳过) expect(await 驳回恢复申请(客户id, "不予恢复")).toMatchObject({ ok: true });
    await 挪到几天前(31);
    expect(await 申请()).toEqual({ ok: true, 提示: 申请话.已发 });
    const 们 = await 铃铛申请们();
    expect(们).toHaveLength(2);
    expect(们.filter((r) => r.驳回客户).map((r) => r.id)).toEqual(们.filter((r) => r.id !== 旧.id).map((r) => r.id));
    expect(await 驳回恢复申请(客户id, "点了旧的", 旧.id)).toMatchObject({ ok: false });
    expect(await 有待驳回申请(客户id)).toBe(true);
  });

  it("[T-0946] 申请人停用、恢复时没收到回执：客户再标无效后旧申请不算在等，铃铛和详情都不摆「驳回」", async () => {
    await 申请();
    await 挪到几天前(1);
    expect((await 铃铛申请们())[0].驳回客户).toBe(客户id);
    await prisma.user.update({ where: { id: 销 }, data: { active: false } });
    expect(await 恢复无效并重查("手机号", 号)).toMatchObject({ ok: true });
    await 等通知推完();
    expect(await prisma.entNotice.count({ where: { kind: "恢复回执" } })).toBe(0);
    expect(await 标无效([客户id])).toMatchObject({ ok: true, updated: 1 });
    expect((await 铃铛申请们())[0].驳回客户).toBeUndefined();
    expect(await 有待驳回申请(客户id)).toBe(false);
    // 别人在这一轮新申请的照常在等
    await 申请(另, "小另");
    expect((await 铃铛申请们()).filter((r) => r.驳回客户).map((r) => r.title.startsWith("小另"))).toEqual([true]);
  });
});

describe("[T-0946] 申请人看不到这位客户时照样能申请", () => {
  const 本人跑 = <T,>(f: () => Promise<T>) => 以谁的身份(mocks.user.id, f);
  const 查得到 = () => 本人跑(async () => !!(await prisma.customer.findUnique({ where: { id: 客户id }, select: { id: true } })));
  const 申请 = () => 本人跑(() => 申请恢复无效号码的客户("手机号", 号));
  const 核 = async () => {
    const r = await 申请();
    expect(r).toEqual({ ok: true, 提示: 申请话.已发 });
    expect(JSON.stringify(r)).not.toContain("无效客户甲");
    expect(await prisma.entNotice.count({ where: { kind: "申请恢复" } })).toBe(2);
    expect(await 申请()).toEqual({ ok: true, 已申请过: true, 提示: 申请话.已申请过 });
  };
  beforeEach(async () => {
    await prisma.customer.update({ where: { id: 客户id }, data: { poolInvalidAt: new Date(0), poolPrevOwnerId: 另, bizLine: "外贸" } });
    await setSetting(规则.按组织看客户.key, true);
    invalidateSettingsCache();
    忘掉企业版范围();
  });

  it("原负责人（退回公海后自己看不到）：能申请；被驳回后再点说已被驳回，话里不带客户名", async () => {
    当(另, "小另", "SALES");
    expect(await 查得到()).toBe(false);
    await 核();
    当(管, "老板", "ADMIN");
    expect(await 本人跑(() => 有待驳回申请(客户id))).toBe(true);
    expect(await 本人跑(() => 驳回恢复申请(客户id, "不予恢复"))).toMatchObject({ ok: true });
    当(另, "小另", "SALES");
    expect(await 申请()).toEqual({ ok: true, 已申请过: true, 提示: 申请话.已驳回 });
  });

  it("公海别线的销售：能申请", async () => {
    await prisma.entMember.update({ where: { userId: 销 }, data: { line: "内贸" } });
    忘掉企业版范围();
    当(销, "小销", "SALES");
    await 核();
  });

  it("别的销售：能申请；客户真恢复了照旧说已不是无效", async () => {
    当(销, "小销", "SALES");
    await 核();
    await prisma.customer.update({ where: { id: 客户id }, data: { poolInvalidAt: null } });
    expect(await 申请()).toEqual({ ok: true, 已不在: true, 提示: 申请话.不是无效 });
  });
});
