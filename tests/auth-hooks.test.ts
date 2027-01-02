/**
 * 登录认人的开机登记口（T-1921，lib/auth-hooks.ts、flows-boot/auth-hooks.ts）：没接上一律不认人；
 * 接上后岗位账号、切换视图的判断照旧；模块各载一份也认同一份登记。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const 罐 = vi.hoisted(() => ({ 票: new Map<string, string>() }));
const 假头 = vi.hoisted(() => () => ({
  cookies: async () => ({
    get: (n: string) => (罐.票.has(n) ? { name: n, value: 罐.票.get(n)! } : undefined),
    set: (n: string, v: string) => void 罐.票.set(n, v),
    delete: (n: string) => void 罐.票.delete(n),
  }),
  headers: async () => new Headers(),
}));
vi.mock("next/headers", 假头);
vi.mock("next/headers.js", 假头);
vi.mock("next/navigation", () => ({
  redirect: (去: string) => {
    throw new Error(`跳到 ${去}`);
  },
}));

import { readFileSync } from "node:fs";
import { SignJWT } from "jose";
import { prisma } from "@/lib/prisma";
import { readSecret } from "@/lib/secret";
import { resetDb } from "./reset";
import { getCurrentUser, requireUser, 岗位登录人, 代某人跑 } from "@/lib/auth";
import { 取登录口, 登记登录口, type 登录口 } from "@/lib/auth-hooks";
import { 视图票, 签视图票 } from "@/lib/view-as-core";

const 时刻 = 1_700_000_000_000;
let 总管 = "";
let 甲 = "";
let 原口: 登录口;

const 签会话 = (sub: string) =>
  new SignJWT({ ims: 时刻 }).setProtectedHeader({ alg: "HS256" }).setSubject(sub).setIssuedAt().setExpirationTime("1h").sign(new TextEncoder().encode(readSecret()));
async function 登录成(id: string) {
  罐.票.clear();
  罐.票.set("crm_session", await 签会话(id));
}

describe("登录认人的登记口", () => {
  beforeEach(async () => {
    原口 = 取登录口();
    await resetDb();
    vi.stubEnv("CRM_ENTERPRISE", "1");
    罐.票.clear();
    const 部 = (await prisma.entDept.create({ data: { name: "销售一部" } })).id;
    const 建 = async (名: string, bizRole: string) => {
      const u = await prisma.user.create({ data: { email: `${名}@t`, name: 名, title: "", role: "SALES", password: "x" } });
      await prisma.entMember.create({ data: { userId: u.id, deptId: bizRole === "director" ? null : 部, bizRole } });
      return u.id;
    };
    总管 = await 建("总管", "director");
    甲 = await 建("业务员甲", "sales");
  });
  afterEach(() => {
    登记登录口(原口);
    vi.unstubAllEnvs();
    罐.票.clear();
  });
  afterAll(() => prisma.$disconnect());

  it("没接上：带有效登录票也拒绝，页面、岗位账号、代跑三条路都报错，不跳登录页也不放行", async () => {
    await 登录成(甲);
    const 本人 = (await getCurrentUser())!;
    登记登录口(null);
    await expect(getCurrentUser()).rejects.toThrow("账号判断没接上");
    await expect(requireUser()).rejects.toThrow("账号判断没接上");
    await expect(岗位登录人()).rejects.toThrow("账号判断没接上");
    await expect(代某人跑(本人, () => getCurrentUser())).rejects.toThrow("账号判断没接上");
  });

  it("没接上：带着切换视图的票也报错，不退成本人", async () => {
    await 登录成(总管);
    罐.票.set(视图票, await 签视图票(总管, 甲, 时刻));
    登记登录口(null);
    await expect(getCurrentUser()).rejects.toThrow("账号判断没接上");
  });

  it("没接上：没有登录票的人照旧是没登录", async () => {
    登记登录口(null);
    expect(await getCurrentUser()).toBeNull();
  });

  it("接上后：本人、切换视图、被看的人不能看时退回本人，和改前一样", async () => {
    await 登录成(总管);
    expect((await getCurrentUser())!.id).toBe(总管);
    罐.票.set(视图票, await 签视图票(总管, 甲, 时刻));
    expect(await getCurrentUser()).toMatchObject({ id: 甲, 视图由: { id: 总管 } });
    罐.票.set(视图票, await 签视图票(总管, 总管, 时刻));
    expect((await getCurrentUser())!.视图由).toBeUndefined();
  });

  it("模块另载一份，取到的还是同一份登记", async () => {
    vi.resetModules();
    const 另一份 = await import("@/lib/auth-hooks");
    expect(另一份.取登录口).not.toBe(取登录口);
    expect(另一份.取登录口()).toBe(原口);
    const 假: 登录口 = { 是岗位账号: async () => true, 能以视图看: async () => false };
    另一份.登记登录口(假);
    expect(取登录口()).toBe(假);
    await 登录成(甲);
    expect(await getCurrentUser()).toBeNull();
    expect((await 岗位登录人())!.id).toBe(甲);
  });

  it("开机最先接上，且不吞错", () => {
    expect(readFileSync("src/instrumentation-node.ts", "utf8")).toMatch(/export async function register\(\) \{\n(  \/\/.*\n)*  await import\("\.\/flows-boot\/auth-hooks"\);/);
  });
});
