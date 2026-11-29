/**
 * 查重撞上公海里「已标无效」的客户（M-权限-03、X-137，Z6）：
 *   三个入口（建档向导 / 首页「+」查重 = 查号码、首页 AI 建档 = AI建档查重详 / applyProposal）都说「已标无效」，不给领取；
 *   有恢复权限的（系统管理员）给「恢复有效」入口（恢复无效并重查），没权限的只提示、说找谁；恢复后回到普通「公海待捞」。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ 关项目: false, user: { id: "", name: "", email: "t", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/business", async (原) => { const m = await 原<typeof import("@/lib/business")>(); return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), ...(mocks.关项目 ? { projectMode: false } : {}) }) }; });
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 查号码, 恢复无效并重查 } from "@/app/(app)/customers/number-actions";
import { AI建档查重详 } from "@/lib/enterprise/ai-lead-dedupe";
import { 查重提示 } from "@/lib/enterprise/contact-format";
import { applyProposal } from "@/app/(app)/dashboard/apply";

let 管: string, 销: string, 另: string, 客户id: string;
const 当 = (id: string, name: string, role: string) => { mocks.user = { ...mocks.user, id, name, role }; };
const 号 = "13900000188";

afterEach(() => { vi.unstubAllEnvs(); mocks.关项目 = false; });
beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("business", { projectMode: true });
  管 = (await prisma.user.create({ data: { email: "boss", name: "老板", title: "", role: "ADMIN", password: "x" } })).id;
  销 = (await prisma.user.create({ data: { email: "sale", name: "小销", title: "", role: "SALES", password: "x" } })).id;
  另 = (await prisma.user.create({ data: { email: "other", name: "小另", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.createMany({ data: [{ userId: 管, bizRole: "director" }, { userId: 销, bizRole: "sales" }, { userId: 另, bizRole: "sales" }] });
  const c = await prisma.customer.create({ data: { name: "无效客户甲", phone: "", followStatus: "待跟进", decisionStatus: "了解中", salesOwnerId: 另, poolInvalidAt: new Date() } });
  await prisma.contact.create({ data: { customerId: c.id, name: "", phone: 号, isPrimary: true } });
  await prisma.customerPool.create({ data: { customerId: c.id, userId: 另 } });
  客户id = c.id;
});

describe("入口一、二：建档向导 / 首页「+」查重（查号码）", () => {
  it("没权限的销售：说已标无效、不给恢复键、不给领取", async () => {
    当(销, "小销", "SALES");
    const r = await 查号码("手机号", 号);
    expect(r).toMatchObject({ ok: true, 状态: "公海待捞", 提示: 查重提示.已标无效, 已标无效: true });
    expect(r).not.toHaveProperty("可恢复");
    expect(r).not.toHaveProperty("市场可领");
    // 话术不替有权限的副手说「要系统管理员先恢复」；查重框入口只说状态、不说「本次录入已拦截」
    expect(查重提示.已标无效).not.toContain("系统管理员");
    expect(查重提示.已标无效查).not.toContain("拦截");
    expect(查重提示.已标无效查).not.toContain("系统管理员");
  });

  it("系统管理员：已标无效 + 可恢复", async () => {
    当(管, "老板", "ADMIN");
    expect(await 查号码("手机号", 号)).toMatchObject({ ok: true, 状态: "公海待捞", 已标无效: true, 可恢复: true });
  });

  it("没标无效的公海客户照旧：公海待捞、没有已标无效", async () => {
    await prisma.customer.update({ where: { id: 客户id }, data: { poolInvalidAt: null } });
    当(销, "小销", "SALES");
    const r = await 查号码("手机号", 号);
    expect(r).toMatchObject({ ok: true, 状态: "公海待捞", 提示: 查重提示.公海待捞 });
    expect(r).not.toHaveProperty("已标无效");
  });
});

describe("恢复无效并重查", () => {
  it("系统管理员恢复：客户去掉无效标记、记审计、回普通公海待捞", async () => {
    当(管, "老板", "ADMIN");
    const r = await 恢复无效并重查("手机号", 号);
    expect(r).toMatchObject({ ok: true });
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 客户id } })).poolInvalidAt).toBeNull();
    expect(await prisma.auditLog.count({ where: { action: "pool-restore", entityId: 客户id } })).toBe(1);
    expect(r.ok && r.查).toMatchObject({ ok: true, 状态: "公海待捞", 提示: 查重提示.公海待捞 });
    expect(r.ok && r.查).not.toHaveProperty("已标无效");
  });

  it("没权限的销售：不恢复、客户仍无效", async () => {
    当(销, "小销", "SALES");
    const r = await 恢复无效并重查("手机号", 号);
    expect(r).toMatchObject({ ok: false });
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 客户id } })).poolInvalidAt).not.toBeNull();
  });

  it("已被别人先恢复：不报错，按最新结论摆", async () => {
    await prisma.customer.update({ where: { id: 客户id }, data: { poolInvalidAt: null } });
    当(管, "老板", "ADMIN");
    expect(await 恢复无效并重查("手机号", 号)).toMatchObject({ ok: true, 已不在: true, 提示: 查重提示.被别人恢复了 });
  });

  it("先后两次恢复：第二次得到「被别人恢复了」（还在公海）", async () => {
    当(管, "老板", "ADMIN");
    expect(await 恢复无效并重查("手机号", 号)).toMatchObject({ ok: true, 提示: "已恢复成有效客户，可以照常领取或分配" });
    const r = await 恢复无效并重查("手机号", 号);
    expect(r).toMatchObject({ ok: true, 已不在: true, 提示: 查重提示.被别人恢复了 });
    expect(r.ok && r.查).toMatchObject({ 状态: "公海待捞" });
  });

  it("先后两次恢复：中间客户已被领走，第二次不说公海待捞，用查重自己的那句", async () => {
    当(管, "老板", "ADMIN");
    await 恢复无效并重查("手机号", 号);
    await prisma.customerPool.deleteMany({ where: { customerId: 客户id } });
    await prisma.customer.update({ where: { id: 客户id }, data: { salesOwnerId: 销 } });
    const r = await 恢复无效并重查("手机号", 号);
    expect(r).toMatchObject({ ok: true, 已不在: true });
    expect(r.ok && r.查.ok && r.查.状态).not.toBe("公海待捞");
    expect(r.ok && r.提示).not.toBe(查重提示.被别人恢复了);
    expect(r.ok && r.提示).toBe(r.ok && r.查.ok ? r.查.提示 : "");
  });

  it("两人同时点：后到的恢复 0 个，提示「已被别人恢复」、不说「已恢复」", async () => {
    当(管, "老板", "ADMIN");
    // 查重可恢复 那一刻还是无效、动手前被别人恢复了：让第一次 updateMany 先落空
    const 原 = prisma.customer.updateMany.bind(prisma.customer);
    const 桩 = vi.spyOn(prisma.customer, "updateMany").mockImplementationOnce((async () => { await 原({ where: { id: 客户id }, data: { poolInvalidAt: null } }); return { count: 0 }; }) as never);
    try {
      const r = await 恢复无效并重查("手机号", 号);
      expect(r).toMatchObject({ ok: true, 已不在: true, 提示: 查重提示.被别人恢复了 });
      expect(r.ok && r.提示).not.toContain("已恢复成");
    } finally { 桩.mockRestore(); }
  });

  it("两人同时点、且客户在两次之间被领走：不说公海待捞，用查重自己的那句（Z6 r6 可改3）", async () => {
    当(管, "老板", "ADMIN");
    const 原 = prisma.customer.updateMany.bind(prisma.customer);
    const 桩 = vi.spyOn(prisma.customer, "updateMany").mockImplementationOnce((async () => {
      await 原({ where: { id: 客户id }, data: { poolInvalidAt: null, salesOwnerId: 销 } });
      await prisma.customerPool.deleteMany({ where: { customerId: 客户id } });
      return { count: 0 };
    }) as never);
    try {
      const r = await 恢复无效并重查("手机号", 号);
      expect(r).toMatchObject({ ok: true, 已不在: true });
      expect(r.ok && r.查.ok && r.查.状态).not.toBe("公海待捞");
      expect(r.ok && r.提示).not.toBe(查重提示.被别人恢复了);
      expect(r.ok && r.提示).toBe(r.ok && r.查.ok ? r.查.提示 : "");
    } finally { 桩.mockRestore(); }
  });

  it("非项目模式：查号码不摆恢复键，恢复无效并重查也不动手", async () => {
    mocks.关项目 = true; // 企业版平时锁着项目模式，这里只验 查重可恢复 自己也判了
    当(管, "老板", "ADMIN");
    expect(await 查号码("手机号", 号)).not.toHaveProperty("可恢复");
    expect(await 恢复无效并重查("手机号", 号)).toMatchObject({ ok: false });
    expect((await prisma.customer.findUnique({ where: { id: 客户id } }))?.poolInvalidAt).not.toBeNull();
  });
});

describe("入口三：首页 AI 建档", () => {
  it("没权限的销售：话说已标无效、不带无效号、不带公海号", async () => {
    const r = await AI建档查重详([{ 类型: "手机号", 值: 号, 键: 号 }] as never, { id: 销, name: "小销" });
    expect(r).toMatchObject({ 话: 查重提示.已标无效找人 });
    expect(r?.话).toContain(查重提示.找管理员恢复);
    expect(r).not.toHaveProperty("无效");
    expect(r).not.toHaveProperty("公海");
  });

  it("系统管理员：带无效号，卡片给恢复键", async () => {
    const r = await AI建档查重详([{ 类型: "手机号", 值: 号, 键: 号 }] as never, { id: 管, name: "老板" });
    expect(r).toMatchObject({ 话: 查重提示.已标无效, 无效: { 类型: "手机号", 值: 号 } });
    expect(r?.话).not.toContain(查重提示.找管理员恢复); // 能恢复的人有恢复键，不加这句
  });

  it("applyProposal 把无效号交回卡片（有权限）/ 不交（没权限）", async () => {
    const 卡 = { id: "p1", kind: "add_lead" as const, customerId: "", customerName: "", reason: "测试", name: "星河电子", contact: "周经理", phone: 号, source: "展会", status: "待跟进", remark: "", 分配方式: 4, 业务线: "内贸", 节点: "潜客培育", 明确回复: false };
    当(管, "老板", "ADMIN");
    expect(await applyProposal(卡 as never)).toMatchObject({ ok: false, error: 查重提示.已标无效, 无效号: { 类型: "手机号", 值: 号 } });
    当(销, "小销", "SALES");
    const r = await applyProposal(卡 as never);
    expect(r).toMatchObject({ ok: false, error: 查重提示.已标无效找人 });
    expect(r).not.toHaveProperty("无效号");
    expect(await prisma.customer.count()).toBe(1);
  });
});
