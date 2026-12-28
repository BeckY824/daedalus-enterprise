/**
 * T-1029：企业版每人一把自己的钥匙。走 /api/mcp 路由本身（没有 cookie），人和数据都是编的。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { POST } from "@/app/api/mcp/route";
import { 生成令牌 } from "@/lib/mcp/token";
import { 认钥匙, 生成钥匙, 撤钥匙, 钥匙们, 设总开关, 设可接, 占一次, 每分钟上限 } from "@/lib/mcp/ent-keys";

let 甲: string;
let 乙: string;

async function 建人(email: string, name: string, bizRole: string) {
  const u = await prisma.user.create({ data: { email, name, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return u.id;
}
async function 调(key: string, name = "search_customers", args: object = {}) {
  const res = await POST(new Request("http://x/api/mcp", {
    method: "POST",
    headers: { authorization: `Bearer ${key}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  }));
  return { status: res.status, body: JSON.stringify(await res.json()) };
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  await resetDb();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  invalidateSettingsCache();
  忘掉企业版范围();
  甲 = await 建人("a", "销售甲", "sales");
  乙 = await 建人("b", "销售乙", "sales");
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  await prisma.customer.create({ data: { name: "甲的虚构公司", phone: "", salesOwnerId: 甲 } });
  await prisma.customer.create({ data: { name: "乙的虚构公司", phone: "", salesOwnerId: 乙 } });
  invalidateSettingsCache();
  忘掉企业版范围();
  await 设总开关(true);
  await 设可接(甲, true);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("每人一把钥匙", () => {
  it("只查到本人的，写明范围；记一条用量，不记内容", async () => {
    const r = await 调(await 生成钥匙(甲), "search_customers", { scope: "team", query: "虚构" });
    expect(r.status).toBe(200);
    expect(r.body).toContain("甲的虚构公司");
    expect(r.body).not.toContain("乙的虚构公司");
    expect(r.body).toContain("本人看得到的范围");
    const 行 = await prisma.auditLog.findMany({ where: { action: "ai_use", entityId: "mcp" } });
    expect(行).toHaveLength(1);
    expect(行[0].userId).toBe(甲);
    expect(行[0].summary).toMatch(/search_customers，\d+ 条/);
    expect(行[0].summary).not.toContain("虚构");
    expect((await 钥匙们())[0].lastUsedAt).not.toBeNull();
  });

  it("库里只有摘要；重新生成、撤销后旧的马上失效；以前的共用钥匙不认", async () => {
    const 旧 = await 生成钥匙(甲);
    expect(JSON.stringify(await prisma.userPref.findMany()).includes(旧)).toBe(false);
    const 新 = await 生成钥匙(甲);
    expect((await 调(旧)).status).toBe(401);
    expect((await 调(新)).status).toBe(200);
    await 撤钥匙(甲);
    expect((await 调(新)).status).toBe(401);
    expect((await 调((await 生成令牌(甲)).token)).status).toBe(401);
  });

  it("没勾选、取消勾选、停用、改成只读管理员：下一次就拒，话写清楚；总开关再打开原钥匙还能用", async () => {
    const k = await 生成钥匙(甲);
    const 未勾 = await 调(await 生成钥匙(乙));
    expect(未勾.status).toBe(403);
    expect(未勾.body).toContain("没有给你开通");
    await 设可接(甲, false);
    expect((await 调(k)).body).toContain("没有给你开通");
    await 设可接(甲, true);
    await 设总开关(false);
    expect((await 调(k)).body).toContain("关掉了");
    await 设总开关(true);
    expect((await 调(k)).status).toBe(200);
    await prisma.user.update({ where: { id: 甲 }, data: { active: false } });
    expect((await 调(k)).body).toContain("停用");
    await prisma.user.update({ where: { id: 甲 }, data: { active: true } });
    await prisma.entMember.updateMany({ where: { userId: 甲 }, data: { bizRole: "admin" } });
    忘掉企业版范围();
    expect((await 调(k)).body).toContain("带管理员身份的账号不开放");
  });

  it("销售改成教练：按教练的范围算（看得到别人的）", async () => {
    const k = await 生成钥匙(甲);
    await prisma.entMember.updateMany({ where: { userId: 甲 }, data: { bizRole: "coach" } });
    忘掉企业版范围();
    const r = await 调(k, "search_customers", { scope: "team", query: "虚构" });
    expect(r.status).toBe(200);
    expect(r.body).toContain("乙的虚构公司");
    expect((await 认钥匙(k)).ok).toBe(true);
  });

  it("每人每分钟有上限，说几秒后再试，过了窗口放行，不连累别人", () => {
    const t = 1_000_000;
    for (let i = 0; i < 每分钟上限; i++) expect(占一次("u1", t)).toBeNull();
    expect(占一次("u1", t + 1000)).toBe(59);
    expect(占一次("u2", t + 1000)).toBeNull();
    expect(占一次("u1", t + 60_001)).toBeNull();
  });
});
