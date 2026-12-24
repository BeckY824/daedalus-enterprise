/**
 * 财务板块三份名单和岗位账号（T-1056）：在生产 / 发运名单里、又没有业务角色的人，公共认人那一处就不给（页面跳发货待办、接口当没登录）；
 * 财务名单和「可标已开票」合成一份。认人走真的会话票，不 mock lib/auth。人和数据都是编的。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const 罐 = vi.hoisted(() => ({ 票: undefined as string | undefined }));
const 假头 = vi.hoisted(() => () => ({
  cookies: async () => ({ get: (n: string) => (n === "crm_session" && 罐.票 ? { value: 罐.票 } : undefined), getAll: () => [], has: () => false, set: () => {}, delete: () => {} }),
  headers: async () => new Headers(),
}));
vi.mock("next/headers", 假头);
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { SignJWT } from "jose";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { readSecret } from "@/lib/secret";
import { getCurrentUser, requireUser } from "@/lib/auth";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 读组织 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 能标已开票, 能填结算, 在财务名单, 开票列表财务 } from "@/lib/enterprise/permissions";
import { 指定人键 } from "@/lib/enterprise/finance-people-core";
import { 存指定人, 能办, 指定人们 } from "@/lib/enterprise/finance-people";
import { 财务板块开着 } from "@/lib/project/finance-board/switch";
import { 读成员 } from "@/lib/enterprise/feishu-identity";
import { 能被看 } from "@/lib/enterprise/view-as";
import { changeMyPassword } from "@/app/(app)/settings/actions";
import { 哈希密码, 核对密码串 } from "@/lib/password";

type 人 = { id: string; name: string; role: string };
let 管: 人, 岗: 人, 兼: 人, 无角色: 人, 财: 人;
const 造 = async (key: string, bizRole: string, title = ""): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title, role: "SALES", password: "x", feishuOpenId: `ou_${key}` } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, role: "SALES" };
};
/** 签发时刻写死：只和改密时刻比，账号没改过密码 */
const 签发时刻 = 1_900_000_000_000;
const 登录 = async (u: 人) => { 罐.票 = await new SignJWT({ sub: u.id, ims: 签发时刻 }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("1h").sign(new TextEncoder().encode(readSecret())); };
const 清 = () => { invalidateSettingsCache(); 忘掉企业版范围(); };
const 开 = async (v: boolean) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", v); 清(); };
const 名单 = async (v: object) => { await setSetting(指定人键, v); 清(); };
const 跳去 = async (): Promise<string> => { try { await requireUser(); return "放行"; } catch (e) { return String((e as { digest?: string }).digest).split(";")[2]; } };

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造("dir", "director"); 岗 = await 造("mfg", ""); 兼 = await 造("s1", "sales"); 无角色 = await 造("none", ""); 财 = await 造("fin", "admin", "财务");
  await 名单({ 生产: [岗.id], 发运: [兼.id] });
  await 开(true);
});
afterEach(() => { 罐.票 = undefined; vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("岗位账号", () => {
  it("名单里没有业务角色的人：接口当没登录，页面和动作跳发货待办", async () => {
    await 登录(岗);
    expect(await getCurrentUser()).toBeNull();
    expect(await 跳去()).toBe("/shipping");
  });
  it("接口真打一遍：附件、通知都是 401", async () => {
    await 登录(岗);
    const { NextRequest } = await import("next/server");
    const { GET } = await import("@/app/api/attachments/route");
    const r = await (GET as (q: unknown, c: unknown) => Promise<Response>)(new NextRequest("http://localhost/api/attachments?projectId=x"), { params: Promise.resolve({}) });
    expect(r.status).toBe(401);
  });
  it("已有业务角色的人进名单、不在名单里的无角色账号：都和原来一样", async () => {
    for (const u of [兼, 无角色, 管]) { await 登录(u); expect((await getCurrentUser())?.id).toBe(u.id); expect(await 跳去()).toBe("放行"); }
  });
  it("总开关关着：名单不认，和现在一样", async () => {
    await 开(false); await 登录(岗);
    expect((await getCurrentUser())?.id).toBe(岗.id);
  });
  it("开关缓存还没跟上（别的进程刚开、本进程刚起）：照样认得出岗位账号，组织表也不会把「没有」缓存下去", async () => {
    await 开(false); await 读组织();
    // 绕过 写能力开关，只改库：等于别的进程打开的，本进程的开关缓存还是关
    await prisma.setting.update({ where: { key: "enterprise.cap.finance-board" }, data: { value: "true" } }); 清();
    expect(财务板块开着()).toBe(false);
    expect((await 读组织()).岗位账号?.has(岗.id)).toBe(true);
    await 登录(岗);
    expect(await getCurrentUser()).toBeNull();
    expect(await 跳去()).toBe("/shipping");
    清能力缓存(); await 载入能力开关();
    expect(能办("生产", { id: 岗.id, role: "SALES" }, await 读组织())).toBe(true);
  });
  it("第二道拦：就算有入口漏了公共拦截，数据范围层也一条不给，公海也不给；写不进；关着照旧看公海", async () => {
    const 公 = await prisma.customer.create({ data: { name: "编的公海客户", phone: "13800000001", salesOwnerId: 管.id } });
    await prisma.project.create({ data: { name: "编的项目", customerId: 公.id, ownerId: 管.id, creatorId: 管.id } });
    await prisma.customerPool.create({ data: { customerId: 公.id, userId: 管.id } }); // 在公海里：没业务角色的普通账号看得到，岗位账号看不到
    const 数 = (id: string) => 以谁的身份(id, async () => [await prisma.customer.count(), await prisma.project.count(), (await prisma.customer.findUnique({ where: { id: 公.id } })) ? 1 : 0]);
    expect(await 数(岗.id)).toEqual([0, 0, 0]);
    expect(await 数(管.id)).toEqual([1, 1, 1]);
    expect((await 数(无角色.id))[0]).toBe(1);
    await expect(以谁的身份(岗.id, () => prisma.customer.create({ data: { name: "写不进", phone: "13800000002", salesOwnerId: 管.id } }))).rejects.toThrow("只能办发货待办");
    await 开(false);
    expect((await 数(岗.id))[0]).toBe(1);
  });
  it("从名单里拿掉：照样进不了别的页，不会变回能看公海的普通账号；给了业务角色才放开", async () => {
    expect(await 存指定人(管, await 读组织(), "生产", [])).toEqual({ ok: true }); 清();
    await 登录(岗);
    expect(await getCurrentUser()).toBeNull();
    罐.票 = undefined;
    await prisma.entMember.update({ where: { userId: 岗.id }, data: { bizRole: "sales" } }); 清();
    await 登录(岗);
    expect((await getCurrentUser())?.id).toBe(岗.id);
  });
  it("飞书里也不认；系统管理员不能以他的视图查看", async () => {
    expect(await 读成员("ou_mfg")).toBeNull();
    expect((await 读成员("ou_s1"))?.id).toBe(兼.id);
    expect(能被看(await 读组织(), 岗.id)).toBe(false);
  });
});

describe("岗位账号改自己的密码", () => {
  const 原密 = "old-pass-123", 新密 = "new-pass-456";
  const 设密 = async (u: 人) => prisma.user.update({ where: { id: u.id }, data: { password: await 哈希密码(原密) } });
  it("能改：改完新密码对得上，日志里没有口令", async () => {
    await 设密(岗); await 登录(岗);
    expect(await changeMyPassword(原密, 新密)).toEqual({ ok: true });
    expect(await 核对密码串(新密, (await prisma.user.findUniqueOrThrow({ where: { id: 岗.id } })).password)).toBe(true);
    // 按系统管理员身份查：岗位账号自己读日志是空的
    const 志 = JSON.stringify(await 以谁的身份(管.id, async () => await prisma.auditLog.findMany({ where: { action: "password" } })));
    expect(志).toContain(岗.id);
    expect([志.includes(原密), 志.includes(新密)]).toEqual([false, false]);
  });
  it("原密码错照旧拒；总开关关着：照旧当普通账号改", async () => {
    await 设密(岗); await 登录(岗);
    expect((await changeMyPassword("wrong-pass", 新密)).ok).toBe(false);
    罐.票 = undefined; await 开(false); await 登录(岗);
    expect(await changeMyPassword(原密, 新密)).toEqual({ ok: true });
  });
  it("壳上有改密码的入口", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { createElement } = await import("react");
    const { default: PostShell } = await import("@/app/(app)/shipping/PostShell");
    expect(renderToStaticMarkup(createElement(PostShell, { 名: "测试", children: null }))).toContain("改密码");
  });
});

describe("财务名单合成一份", () => {
  it("开着：进了财务名单就能标已开票、填结算，不用再进「可标已开票」；关着：照旧看「可标已开票」", async () => {
    await 名单({ 财务: [财.id] });
    const org = await 读组织();
    expect([能标已开票(财, org), 能填结算(财, org)]).toEqual([true, true]);
    await 开(false);
    expect(能标已开票(财, await 读组织())).toBe(false);
  });
  it("名单里的人后来转成销售（不是财务身份了）：不能再标已开票、填结算；写死的两位照旧", async () => {
    await 名单({ 财务: [兼.id, 财.id] });
    const org = await 读组织();
    expect([能标已开票(兼, org), 能填结算(兼, org), 在财务名单(兼.id, org), 能标已开票(财, org)]).toEqual([false, false, false, true]);
    开票列表财务.add(兼.id);
    try { expect(在财务名单(兼.id, org)).toBe(true); } finally { 开票列表财务.delete(兼.id); }
  });
  it("名单设过以后只认名单：人都走了也不回到写死的两位，系统管理员代办；从没设过才用写死的两位", async () => {
    开票列表财务.add(无角色.id);
    try {
      expect(在财务名单(无角色.id, await 读组织())).toBe(true);
      await 名单({ 财务: ["已经走了的人"] });
      const org = await 读组织();
      expect([在财务名单(无角色.id, org), 指定人们("财务", org), 能办("财务", 管, org)]).toEqual([false, [], true]);
      await 开(false);
      expect(在财务名单(无角色.id, await 读组织())).toBe(true);
    } finally { 开票列表财务.delete(无角色.id); }
  });
  it("财务名单只能加财务身份的人", async () => {
    expect((await 存指定人(管, await 读组织(), "财务", [财.id, 兼.id])).ok).toBe(false);
    expect(await 存指定人(管, await 读组织(), "财务", [财.id])).toEqual({ ok: true });
  });
});
