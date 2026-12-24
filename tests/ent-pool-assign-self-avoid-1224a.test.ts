/** 公海分配的原负责人回避（T-1063）：自己放回公海的项目 / 客户，销售管理不能经公海分配分出去；系统管理员豁免，别人分回原负责人照放行 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 不设配额key } from "@/lib/enterprise/lead-assign";
import { 无负责人占位Id } from "@/lib/no-owner-db";
import { 分配公海 } from "@/app/(app)/customers/pool-actions";
import { 分配公海项目 } from "@/app/(app)/pool/actions";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 系统管理员: 人, 销管: 人, 销售: 人;
const 造人 = async (key: string, role: string, bizRole: string, line: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `名-${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, name: u.name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };

let 序号 = 0;
const 公海项目 = async (放的人: 人) => {
  序号 += 1;
  const c = await prisma.customer.create({ data: { name: `客户${序号}`, phone: `138${String(序号).padStart(8, "0")}`, salesOwnerId: 销售.id } });
  return prisma.project.create({ data: { name: `公海项目${序号}`, customerId: c.id, ownerId: "", creatorId: 销售.id, pooledAt: new Date(), poolPrevOwnerId: 放的人.id } });
};
const 公海客户 = async (放的人: 人) => {
  序号 += 1;
  const c = await prisma.customer.create({ data: { name: `公海客户${序号}`, phone: `139${String(序号).padStart(8, "0")}`, salesOwnerId: await 无负责人占位Id(prisma), poolPrevOwnerId: 放的人.id } });
  await prisma.customerPool.create({ data: { customerId: c.id, reason: "手动", userId: 放的人.id } });
  return c;
};
const 项目归 = async (id: string) => (await prisma.project.findUniqueOrThrow({ where: { id } })).ownerId;
const 在公海 = async (id: string) => !!(await prisma.customerPool.findUnique({ where: { customerId: id } }));

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  序号 = 0;
  系统管理员 = await 造人("dir", "ADMIN", "director", null);
  销管 = await 造人("mgr", "SALES", "sales_mgr,sales", "内贸");
  销售 = await 造人("ns", "SALES", "sales", "内贸");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(不设配额key, true);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

describe("公海分配项目：原负责人回避", () => {
  it("自己放回的那个不分、写原因，其余照分", async () => {
    const 我的 = await 公海项目(销管), 别的 = await 公海项目(销售);
    const r = await 以(销管, () => 分配公海项目([我的.id, 别的.id], 销管.id));
    expect(r).toMatchObject({ ok: true, 分到: [别的.id], 没分到: [{ id: 我的.id, 原因: expect.stringContaining("回避") }] });
    expect(await 项目归(我的.id)).toBe("");
  });
  it("系统管理员豁免；上级分回原负责人照放行", async () => {
    const 甲 = await 公海项目(系统管理员), 乙 = await 公海项目(销售);
    expect(await 以(系统管理员, () => 分配公海项目([甲.id], 销售.id))).toMatchObject({ ok: true, 分到: [甲.id] });
    expect(await 以(销管, () => 分配公海项目([乙.id], 销售.id))).toMatchObject({ ok: true, 分到: [乙.id] });
  });
});

describe("分配公海（客户行、带项目行）：原负责人回避", () => {
  it("自己放回的客户不分、写原因且不带客户名，其余照分", async () => {
    const 我的 = await 公海客户(销管), 别的 = await 公海客户(销售);
    const r = await 以(销管, () => 分配公海([我的.id, 别的.id], 销管.id));
    expect(r).toMatchObject({ ok: true, updated: 1, unchanged: 0, 回避: [我的.id], 无效说明: expect.stringContaining("回避") });
    expect((r as { 无效说明: string }).无效说明).not.toContain("公海客户1");
    expect(await 在公海(我的.id)).toBe(true);
    expect(await 在公海(别的.id)).toBe(false);
  });
  it("整批只有自己放回的客户：一个不分，回原因", async () => {
    const 我的 = await 公海客户(销管);
    expect(await 以(销管, () => 分配公海([我的.id], 销售.id))).toMatchObject({ ok: false, error: expect.stringContaining("回避") });
  });
  it("一起勾的项目行同样判", async () => {
    const 客 = await 公海客户(销售), 我的 = await 公海项目(销管);
    const r = await 以(销管, () => 分配公海([客.id], 销售.id, undefined, [我的.id]));
    expect(r).toMatchObject({ ok: true, updated: 1, 项目: { 领到: [], 没领到: [{ id: 我的.id, 原因: expect.stringContaining("回避") }] } });
    expect(await 项目归(我的.id)).toBe("");
  });
  it("系统管理员豁免", async () => {
    const 客 = await 公海客户(系统管理员);
    expect(await 以(系统管理员, () => 分配公海([客.id], 销售.id))).toMatchObject({ ok: true, updated: 1 });
  });
});
