/**
 * 企业版接了飞书登录之后的账号密码（11-03，lib/enterprise/password-login.ts、app/login/actions.ts、lib/auth.ts）：
 *   - 密码只给系统管理员兜底：普通成员、只读管理员知道密码也登不进；登不进一律同一句，不区分没这个号 / 密码错 / 不是系统管理员
 *   - 没接入飞书的销售教练（11-25）：业务角色只有 coach、没绑飞书身份的能用密码登；绑了飞书的教练、兼了别的角色的照旧拒
 *   - 没接飞书（本机、E2E）：照旧谁都能用密码登
 *   - 部署时建的运维号 admin（账号角色 ADMIN）始终能登：系统运营要看实际运行
 *   - 权限只认业务角色、不留兜底：组织表里还没有系统管理员时，账号角色 ADMIN 的照样拒（刚部署用运维号 admin 进）
 *   - 改密（自己改、管理员重置）后，别的设备上改密前签发的会话作废；改密的本人当场续一张新票
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: (key: string) => (jar.has(key) ? { value: jar.get(key)! } : undefined),
    set: (key: string, value: string) => jar.set(key, value),
    delete: (key: string) => jar.delete(key),
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

import { SignJWT } from "jose";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 哈希密码 } from "@/lib/password";
import { login } from "@/app/login/actions";
import { createSession, getSessionUser, SECRET } from "@/lib/auth";
import { changeMyPassword } from "@/actions/member-admin-actions";
import { 密码登录拒绝话 } from "@/lib/enterprise/password-login";

afterAll(() => prisma.$disconnect());
afterEach(() => {
  vi.unstubAllEnvs();
  jar.clear();
});

const 稍等 = () => new Promise((r) => setTimeout(r, 5));
let 序 = 0;
/** 建号：登录名每次不同（登录限流按登录名记，用例之间互不牵连） */
async function 建号(name: string, 密码: string, opt: { role?: string; bizRole?: string; line?: string; feishuOpenId?: string } = {}) {
  const u = await prisma.user.create({
    data: { email: `u${++序}-${Date.now()}`, name, title: "", role: opt.role ?? "SALES", password: await 哈希密码(密码), feishuOpenId: opt.feishuOpenId ?? null },
  });
  if (opt.bizRole !== undefined) await prisma.entMember.create({ data: { userId: u.id, bizRole: opt.bizRole, line: opt.line ?? null } });
  return u;
}
const 接飞书 = () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.stubEnv("MULTI_TENANT", "");
  vi.stubEnv("ENT_FEISHU_APP_ID", "cli_test");
  vi.stubEnv("ENT_FEISHU_APP_SECRET", "s");
};

describe("接了飞书：账号密码只给系统管理员和没接入飞书的销售教练", () => {
  beforeEach(async () => {
    await resetDb();
    接飞书();
  });

  it("系统管理员（总管理、没设业务线）能用密码登", async () => {
    const 管 = await 建号("总管甲", "pass-1234", { bizRole: "director" });
    expect(await login(管.email, "pass-1234")).toEqual({ ok: true });
    expect((await getSessionUser())?.id).toBe(管.id);
  });

  it("普通销售、只读管理员、条线总管理：密码对也拒，说法和密码错一样；都不发会话", async () => {
    await 建号("总管甲", "pass-1234", { bizRole: "director" });
    const 销售 = await 建号("销售甲", "pass-1234", { bizRole: "sales" });
    const 只读 = await 建号("管理员甲", "pass-1234", { role: "ADMIN", bizRole: "admin" });
    const 条线 = await 建号("条线甲", "pass-1234", { bizRole: "director", line: "内贸" });
    for (const u of [销售, 只读, 条线]) expect(await login(u.email, "pass-1234")).toEqual({ ok: false, error: 密码登录拒绝话 });
    expect(await login(销售.email, "wrong-pass")).toEqual({ ok: false, error: 密码登录拒绝话 });
    expect(await login("no-such-user", "pass-1234")).toEqual({ ok: false, error: 密码登录拒绝话 });
    expect(jar.size).toBe(0);
  });

  it("没绑飞书的纯销售教练能用密码登；绑了飞书的教练、没绑飞书的销售、教练兼管理员都拒", async () => {
    await 建号("总管甲", "pass-1234", { bizRole: "director" });
    const 教练 = await 建号("教练甲", "pass-1234", { bizRole: "coach" });
    expect(await login(教练.email, "pass-1234")).toEqual({ ok: true });
    expect((await getSessionUser())?.id).toBe(教练.id);
    jar.clear();
    expect(await login(教练.email, "wrong-pass")).toEqual({ ok: false, error: 密码登录拒绝话 });

    const 飞书教练 = await 建号("教练乙", "pass-1234", { bizRole: "coach", feishuOpenId: "ou_coach_test" });
    const 销售 = await 建号("销售甲", "pass-1234", { bizRole: "sales" });
    const 教练兼管理员 = await 建号("教练丙", "pass-1234", { role: "ADMIN", bizRole: "coach,admin" });
    const 教练兼销售 = await 建号("教练丁", "pass-1234", { bizRole: "coach,sales" });
    const 停用教练 = await 建号("教练戊", "pass-1234", { bizRole: "coach" });
    await prisma.user.update({ where: { id: 停用教练.id }, data: { active: false } });
    for (const u of [飞书教练, 销售, 教练兼管理员, 教练兼销售, 停用教练]) expect(await login(u.email, "pass-1234")).toEqual({ ok: false, error: 密码登录拒绝话 });
    expect(jar.size).toBe(0);
  });

  it("教练兼总管理（没设业务线）按系统管理员算：绑了飞书也能用密码登", async () => {
    const 管 = await 建号("总管乙", "pass-1234", { bizRole: "coach,director", feishuOpenId: "ou_director_test" });
    expect(await login(管.email, "pass-1234")).toEqual({ ok: true });
  });

  it("组织表里还没有系统管理员：账号角色 ADMIN 的也拒（不留兜底），只有运维号 admin 能进", async () => {
    const 老板 = await 建号("老板甲", "pass-1234", { role: "ADMIN" });
    const 销售 = await 建号("销售甲", "pass-1234");
    expect(await login(老板.email, "pass-1234")).toEqual({ ok: false, error: 密码登录拒绝话 });
    expect(await login(销售.email, "pass-1234")).toEqual({ ok: false, error: 密码登录拒绝话 });
    expect(jar.size).toBe(0);
    await prisma.user.create({
      data: { email: "admin", name: "管理员", title: "系统管理员", role: "ADMIN", password: await 哈希密码("pass-1234") },
    });
    expect(await login("admin", "pass-1234")).toEqual({ ok: true });
  });

  it("部署时建的运维号 admin：组织里已有系统管理员、自己没进组织表也能登；改成别的角色就不放", async () => {
    await 建号("总管甲", "pass-1234", { bizRole: "director" });
    const 运维 = await prisma.user.create({
      data: { email: "admin", name: "管理员", title: "系统管理员", role: "ADMIN", password: await 哈希密码("pass-1234") },
    });
    expect(await login("admin", "pass-1234")).toEqual({ ok: true });
    await prisma.user.update({ where: { id: 运维.id }, data: { role: "SALES" } });
    expect(await login("admin", "pass-1234")).toEqual({ ok: false, error: 密码登录拒绝话 });
  });

  it("没接飞书：照旧谁都能用密码登，错了照旧分开说", async () => {
    vi.stubEnv("ENT_FEISHU_APP_ID", "");
    await 建号("总管甲", "pass-1234", { bizRole: "director" });
    const 销售 = await 建号("销售甲", "pass-1234", { bizRole: "sales" });
    expect(await login(销售.email, "pass-1234")).toEqual({ ok: true });
    expect(await login(销售.email, "wrong-pass")).toEqual({ ok: false, error: "密码错误" });
  });
});

describe("改密后旧会话作废", () => {
  beforeEach(() => resetDb());

  it("自己改密：别的设备上的旧票进不来，本人当场换新票、照样在线", async () => {
    const 我 = await 建号("总管甲", "old-pass-123", { role: "ADMIN" });
    await createSession(我.id);
    const 旧票 = jar.get("crm_session")!;
    await 稍等();
    expect(await changeMyPassword("old-pass-123", "new-pass-456")).toEqual({ ok: true });
    const 新票 = jar.get("crm_session")!;
    expect(新票).not.toBe(旧票);
    expect((await getSessionUser())?.id).toBe(我.id);
    jar.set("crm_session", 旧票);
    expect(await getSessionUser()).toBeNull();
    expect((await prisma.user.findUnique({ where: { id: 我.id } }))?.passwordChangedAt).toBeInstanceOf(Date);
  });

  it("停用账号：手上的旧票立刻不认，密码对也登不上", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    const 他 = await 建号("销售丙", "old-pass-123");
    await createSession(他.id);
    expect((await getSessionUser())?.id).toBe(他.id);
    await prisma.user.update({ where: { id: 他.id }, data: { active: false } });
    expect(await getSessionUser()).toBeNull();
    jar.clear();
    expect((await login(他.email, "old-pass-123")).ok).toBeFalsy();
    expect(jar.get("crm_session")).toBeUndefined();
  });

  it("管理员重置别人的密码（写了改密时刻）：那人改密前的票作废，之后登的票能用；没 ims 的老票也作废", async () => {
    const 他 = await 建号("销售甲", "old-pass-123");
    await createSession(他.id);
    const 旧票 = jar.get("crm_session")!;
    await 稍等();
    await prisma.user.update({ where: { id: 他.id }, data: { passwordChangedAt: new Date() } });
    expect(await getSessionUser()).toBeNull();
    await 稍等();
    await createSession(他.id);
    expect((await getSessionUser())?.id).toBe(他.id);
    jar.set("crm_session", 旧票);
    expect(await getSessionUser()).toBeNull();
    const 无ims = await new SignJWT({ sub: 他.id }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("1d").sign(SECRET);
    jar.set("crm_session", 无ims);
    expect(await getSessionUser()).toBeNull();
  });

  it("没改过密的账号：老票（没有 ims）照旧能用", async () => {
    const 他 = await 建号("销售甲", "old-pass-123");
    jar.set("crm_session", await new SignJWT({ sub: 他.id }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("1d").sign(SECRET));
    expect((await getSessionUser())?.id).toBe(他.id);
  });
});
