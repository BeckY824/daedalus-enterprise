/**
 * E-726 第 2 单（审查建议 6）：系统管理员「切换视图」成上级甲时，点代选「我还在跟」服务端拦下（只读话），不留沟通、不留痕、不改最近跟进。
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
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { SignJWT } from "jose";
import { prisma } from "@/lib/prisma";
import { readSecret } from "@/lib/secret";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 开始视图 } from "@/app/(app)/view-as-actions";
import { 三态继续持有 } from "@/app/(app)/customers/tri-state-actions";
import { 三态夜扫 } from "@/lib/enterprise/tri-state-db";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { 加天 } from "@/lib/enterprise/tri-state";
import { 视图只读话 } from "@/lib/enterprise/view-as-words";

vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

const 签会话 = (sub: string) =>
  new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(sub).setIssuedAt().setExpirationTime("1h").sign(new TextEncoder().encode(readSecret()));

describe("切换视图点上级代选被拒（E-726）", () => {
  const 人 = { 总管: "", 甲: "", 乙: "" };
  let 客户 = "";
  beforeEach(async () => {
    await resetDb();
    invalidateSettingsCache();
    vi.stubEnv("CRM_ENTERPRISE", "1");
    罐.票.clear();
    const 建 = async (名: string, bizRole: string, managerId?: string) => {
      const u = await prisma.user.create({ data: { email: `${名}@t`, name: 名, title: "", role: "SALES", password: "x" } });
      await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(bizRole === "director" ? {} : { line: "内贸" }), ...(managerId ? { managerId } : {}) } });
      return u.id;
    };
    人.总管 = await 建("总管", "director");
    人.甲 = await 建("甲", "sales_mgr");
    人.乙 = await 建("乙", "sales", 人.甲);
    客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13800000001", salesOwnerId: 人.乙 } })).id;
    await setSetting("business", { projectMode: true });
    await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 加天(new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10), -60) }, 三态: { ...默认三态规则, 开: true, 内贸: { 沉睡: 21, 待回收: 42, 进公海: 1 }, 外贸: { 沉睡: 21, 待回收: 42, 进公海: 1 } } });
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 罐.票.clear(); 忘掉企业版范围(); });
  afterAll(() => prisma.$disconnect());

  it("总管理切到甲、第 42 天点代选：回只读话，库里不多沟通 / 痕，最近跟进不变", async () => {
    const 日 = (n: number, hm: string) => new Date(new Date(`${加天(new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10), -60)}T${hm}:00+08:00`).getTime() + n * 86400_000);
    await 三态夜扫(日(0, "00:05"));
    await 三态夜扫(日(42, "00:05"));
    vi.useFakeTimers({ toFake: ["Date"], now: 日(42, "10:00") });
    罐.票.set("crm_session", await 签会话(人.总管));
    忘掉企业版范围();
    expect(await 开始视图(人.甲)).toEqual({ ok: true });
    忘掉企业版范围();
    const 痕前 = await prisma.entCustomerStateLog.count();
    expect(await 三态继续持有(客户, null, "电话确认客户下月要追加采购")).toEqual({ ok: false, error: 视图只读话 });
    expect(await prisma.entCustomerStateLog.count()).toBe(痕前);
    expect(await prisma.followUp.count({ where: { customerId: 客户 } })).toBe(0);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 客户 } })).lastFollowAt).toBeNull();
  });
});
