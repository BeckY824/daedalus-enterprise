/**
 * 设置页三份名单（T-1056）：只有系统管理员改得了；日志写清加了谁、减了谁；总开关关着这个动作不改任何东西。人和数据都是编的。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const 谁 = vi.hoisted(() => ({ me: null as unknown }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<typeof import("@/lib/auth")>()), requireUser: async () => 谁.me, getCurrentUser: async () => 谁.me }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 读指定人原文 } from "@/lib/enterprise/finance-people";
import { 设指定人 } from "@/app/(app)/settings/org-actions";
import { 搜设置 } from "@/lib/enterprise/settings-registry";

type 人 = { id: string; name: string; role: string };
let 管: 人, 甲: 人, 乙: 人;
const 造 = async (key: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, role: "SALES" };
};
const 清 = () => { invalidateSettingsCache(); 忘掉企业版范围(); };
const 开 = async (v: boolean) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", v); 清(); };

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造("dir", "director"); 甲 = await 造("a", ""); 乙 = await 造("b", "sales");
  await 开(true);
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("设指定人", () => {
  it("系统管理员能改，日志写加了谁、减了谁", async () => {
    谁.me = 管;
    expect(await 设指定人("生产", [甲.id])).toEqual({ ok: true }); 清();
    expect(await 设指定人("生产", [乙.id])).toEqual({ ok: true });
    expect((await 读指定人原文()).生产).toEqual([乙.id]);
    const 志 = (await prisma.auditLog.findMany({ where: { entity: "Setting" } })).map((x) => x.summary);
    expect(志).toContain("改生产名单：加上 测试a；去掉 无");
    expect(志).toContain("改生产名单：加上 测试b；去掉 测试a");
  });
  it("不是系统管理员，直接调动作也拦", async () => {
    谁.me = 乙;
    expect((await 设指定人("发运", [乙.id])).ok).toBe(false);
    expect((await 读指定人原文()).发运).toEqual([]);
  });
  it("总开关关着：改不了；设置搜索里还是原来那一项", async () => {
    await 开(false); 谁.me = 管;
    expect((await 设指定人("发运", [甲.id])).ok).toBe(false);
    expect((await 读指定人原文()).发运).toEqual([]);
    const 找 = (能力: string[]) => 搜设置("已开票", new Set(["org"]), { 生效能力: new Set(能力), 财务管理开: true }).map((x) => x.项.id);
    expect(找(["finance-mgmt"])).toContain("org.invoice_markers");
    expect(找(["finance-mgmt"])).not.toContain("org.finance_people");
    expect(找(["finance-mgmt", "finance-board"])).toContain("org.finance_people");
    expect(找(["finance-mgmt", "finance-board"])).not.toContain("org.invoice_markers");
  });
});
