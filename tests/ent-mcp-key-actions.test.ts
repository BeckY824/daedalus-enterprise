/**
 * T-1029：企业版钥匙的设置动作（本人 / 总管理 / 切换视图 / 停用），以及经路由核打码、财务、超限。人和数据都是编的。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const 登录 = vi.hoisted(() => ({ user: { id: "", email: "x", name: "", title: "", role: "SALES", avatar: null, guideSeen: true }, 视图: false }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<typeof import("@/lib/auth")>()), requireUser: async () => 登录.user }));
vi.mock("@/lib/enterprise/view-as", async (原) => ({
  ...(await 原<typeof import("@/lib/enterprise/view-as")>()),
  视图外部拒: async () => (登录.视图 ? { ok: false as const, error: "正在切换视图（只读）" } : null),
}));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { POST } from "@/app/api/mcp/route";
import { 查我的外部接入, 生成我的钥匙, 撤销我的钥匙, 查接入管理, 设接入总开关, 设可接人, 撤别人的钥匙 } from "@/app/(app)/settings/mcp-actions";
import { 开启MCP, 查MCP接入, deactivateUser } from "@/app/(app)/settings/actions";
import { reactivateUser } from "@/app/(app)/settings/member-status-actions";
import { 每分钟上限 } from "@/lib/mcp/ent-keys";

let 总: string, 甲: string, 教: string, 财: string;

async function 建人(email: string, name: string, bizRole: string, role = "SALES") {
  const u = await prisma.user.create({ data: { email, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return u.id;
}
const 我是 = (id: string, role = "SALES") => { 登录.user = { ...登录.user, id, name: id, role }; };
async function 调(key: string, name = "search_customers", args: object = {}) {
  const res = await POST(new Request("http://x/api/mcp", {
    method: "POST",
    headers: { authorization: `Bearer ${key}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  }));
  return { status: res.status, body: JSON.stringify(await res.json()) };
}
/** 开总开关、勾上这个人、本人生成 */
async function 开通并生成(id: string) {
  我是(总, "ADMIN");
  expect(await 设接入总开关(true)).toEqual({ ok: true });
  expect(await 设可接人(id, true)).toEqual({ ok: true });
  我是(id);
  const r = await 生成我的钥匙();
  if (!r.ok) throw new Error(r.error);
  return r.令牌;
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  await resetDb();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  invalidateSettingsCache();
  忘掉企业版范围();
  总 = await 建人("d", "总管", "director", "ADMIN");
  甲 = await 建人("a", "销售甲", "sales");
  教 = await 建人("c", "教练丙", "coach");
  财 = await 建人("f", "财务丁", "finance");
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  await prisma.customer.create({ data: { name: "甲的虚构公司", phone: "13900000001", salesOwnerId: 甲 } });
  invalidateSettingsCache();
  忘掉企业版范围();
  登录.视图 = false;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("设置动作", () => {
  it("开关关着、没勾：本人那块不出现、生成不了；勾了才有", async () => {
    我是(甲);
    expect(await 查我的外部接入()).toBeNull();
    expect(await 生成我的钥匙()).toMatchObject({ ok: false });
    expect(await 查接入管理()).toBeNull();
    expect(await 设接入总开关(true)).toMatchObject({ ok: false });
    expect(await 设可接人(甲, true)).toMatchObject({ ok: false });
    expect(await 撤别人的钥匙(总)).toMatchObject({ ok: false });
    const k = await 开通并生成(甲);
    expect(await 查我的外部接入()).toMatchObject({ 钥匙: { lastUsedAt: null } });
    expect((await 调(k)).status).toBe(200);
    const 日志 = JSON.stringify(await prisma.auditLog.findMany());
    expect(日志).toContain("生成了自己的外部 AI 工具钥匙");
    expect(日志.includes(k)).toBe(false);
  });

  it("总管理看得到谁有钥匙、撤得掉；本人看到「被撤」，能重新生成", async () => {
    const k = await 开通并生成(甲);
    我是(总, "ADMIN");
    const 管 = await 查接入管理();
    expect(管?.人.find((x) => x.id === 甲)).toMatchObject({ 可接: true, 钥匙: { lastUsedAt: null } });
    expect(JSON.stringify(管).includes(k)).toBe(false);
    expect(await 撤别人的钥匙(甲)).toEqual({ ok: true });
    expect((await 调(k)).status).toBe(401);
    expect((await 查接入管理())?.人.find((x) => x.id === 甲)?.钥匙).toBeNull();
    我是(甲);
    expect(await 查我的外部接入()).toEqual({ 钥匙: "被撤" });
    expect(await 生成我的钥匙()).toMatchObject({ ok: true });
    expect(await 撤销我的钥匙()).toEqual({ ok: true });
    expect(await 查我的外部接入()).toEqual({ 钥匙: null });
  });

  it("切换视图：看得到状态，动不了", async () => {
    const k = await 开通并生成(甲);
    登录.视图 = true;
    expect(await 查我的外部接入()).toMatchObject({ 钥匙: { lastUsedAt: null } });
    expect(await 生成我的钥匙()).toMatchObject({ ok: false });
    expect(await 撤销我的钥匙()).toMatchObject({ ok: false });
    我是(总, "ADMIN");
    for (const r of [await 设接入总开关(false), await 设可接人(甲, false), await 撤别人的钥匙(甲)]) expect(r).toMatchObject({ ok: false });
    expect((await 调(k)).status).toBe(200);
  });

  it("企业版的共用令牌动作不可用", async () => {
    我是(总, "ADMIN");
    expect(await 开启MCP()).toMatchObject({ ok: false });
    expect(await 查MCP接入()).toMatchObject({ 可用: false, 令牌: null });
  });

  it("停用删钥匙，重新启用要自己再生成", async () => {
    const k = await 开通并生成(甲);
    我是(总, "ADMIN");
    expect(await deactivateUser(甲, 总)).toMatchObject({ ok: true });
    expect(await reactivateUser(甲)).toMatchObject({ ok: true });
    expect((await 调(k)).status).toBe(401);
    我是(甲);
    expect(await 查我的外部接入()).toEqual({ 钥匙: null });
    const 停用条 = await prisma.auditLog.findFirst({ where: { action: "deactivate", entityId: 甲 } });
    expect(停用条?.summary).toContain("连同外部 AI 工具的钥匙一起作废");
  });
});

describe("经路由按本人身份看", () => {
  it("教练能生成；查到的号码打了码", async () => {
    const r = await 调(await 开通并生成(教), "search_customers", { scope: "team", query: "虚构" });
    expect(r.status).toBe(200);
    expect(r.body).toContain("甲的虚构公司");
    expect(r.body).not.toContain("13900000001");
  });

  it("财务：看不到销售名下客户的号码", async () => {
    const r = await 调(await 开通并生成(财), "search_customers", { scope: "team", query: "虚构" });
    expect(r.status).toBe(200);
    expect(r.body).not.toContain("13900000001");
  });

  it("超过每分钟次数：说几秒后再试", async () => {
    const k = await 开通并生成(甲);
    for (let i = 0; i < 每分钟上限; i++) expect((await 调(k)).body).not.toContain("秒后再试");
    expect((await 调(k)).body).toContain("秒后再试");
  });

  it("超限的拒绝同一分钟只记一次日志，过了一分钟再超再记", async () => {
    vi.setSystemTime(Date.now() + 600_000);
    const k = await 开通并生成(甲);
    const 超限条 = () => prisma.auditLog.count({ where: { summary: { contains: "超过每分钟次数上限" } } });
    for (let i = 0; i < 每分钟上限; i++) await 调(k);
    for (let i = 0; i < 5; i++) expect((await 调(k)).body).toContain("秒后再试");
    expect(await 超限条()).toBe(1);
    vi.setSystemTime(Date.now() + 61_000);
    for (let i = 0; i < 每分钟上限 + 2; i++) await 调(k);
    expect(await 超限条()).toBe(2);
  });

  it("范围说明：看得到全部的人不写「不代表全公司」，销售照写", async () => {
    expect((await 调(await 开通并生成(甲))).body).toContain("不代表全公司");
    const r = await 调(await 开通并生成(总));
    expect(r.body).toContain("本人看得到的范围查的");
    expect(r.body).not.toContain("不代表全公司");
  });

  it("销售兼管理员不给接，话里说为什么、换哪个账号", async () => {
    const 兼 = await 建人("e", "兼任戊", "sales,admin");
    忘掉企业版范围();
    我是(总, "ADMIN");
    const r = await 设可接人(兼, true);
    expect(r).toMatchObject({ ok: false });
    if (!r.ok) expect(r.error).toMatch(/管理员能看的范围.*请换不带管理员身份的销售账号/);
  });
});
