/**
 * 公海回收站「恢复」只读管理员当副手也能用（1214A-p2，P-删-02：看和恢复给副手，只读管理员当副手也只能看和恢复；彻底删只给系统管理员）。
 * 每个角色 × 恢复（公海里的无效客户、系统回收站）/ 彻底删 / 领取 / 分配 各一条。只放开「恢复」这一个动作，别的写入口一条不放。
 */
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
import { 回收站副手键 } from "@/lib/enterprise/org";
import { 无负责人占位Id } from "@/lib/no-owner-db";
import { 领取, 分配公海 } from "@/app/(app)/customers/pool-actions";
import { 恢复有效客户, 标无效客户 } from "@/app/(app)/pool/actions";
import { 看已删 } from "@/lib/enterprise/soft-delete";
import { 恢复回收站, 彻底删除回收站 } from "@/app/(app)/settings/trash-actions";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 系统管理员: 人, 销管副手: 人, 只读副手: 人, 教练副手: 人, 只读非副手: 人, 销售: 人, 接手人: 人;

const 造人 = async (key: string, bizRole: string, line: string | null = null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role: bizRole === "director" ? "ADMIN" : "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, name: key, email: `${key}@x`, role: u.role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };

let 序号 = 0;
const 无效公海客户 = async () => {
  序号 += 1;
  const 占位 = await 无负责人占位Id(prisma);
  const c = await prisma.customer.create({ data: { name: `公海客户${序号}`, phone: `139${String(序号).padStart(8, "0")}`, salesOwnerId: 占位, poolInvalidAt: new Date(1e12) } });
  await prisma.customerPool.create({ data: { customerId: c.id, reason: "手动" } });
  return c;
};
const 公海客户 = async () => {
  序号 += 1;
  const 占位 = await 无负责人占位Id(prisma);
  const c = await prisma.customer.create({ data: { name: `有效公海${序号}`, phone: `137${String(序号).padStart(8, "0")}`, salesOwnerId: 占位 } });
  await prisma.customerPool.create({ data: { customerId: c.id, reason: "手动" } });
  return c;
};
const 回收站客户 = async () => {
  序号 += 1;
  return prisma.customer.create({ data: { name: `回收站客户${序号}`, phone: `136${String(序号).padStart(8, "0")}`, salesOwnerId: 销管副手.id, deletedAt: new Date(2e12) } });
};
const 无效了 = async (id: string) => !!(await prisma.customer.findUniqueOrThrow({ where: { id } })).poolInvalidAt;
const 在回收站 = async (id: string) => !!(await 看已删(() => prisma.customer.findUniqueOrThrow({ where: { id } }))).deletedAt;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  序号 = 0;
  系统管理员 = await 造人("dir", "director");
  销管副手 = await 造人("mgr", "sales_mgr");
  只读副手 = await 造人("ro", "admin");
  教练副手 = await 造人("coach", "coach");
  只读非副手 = await 造人("ro2", "admin");
  销售 = await 造人("s1", "sales");
  接手人 = await 造人("s2", "sales");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(不设配额key, true);
  await setSetting(回收站副手键, [销管副手.id, 只读副手.id, 教练副手.id]);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

describe("恢复无效客户（公海回收站）", () => {
  // T-0991：恢复认 能恢复、撤销（再标无效）认 能管公海，回的 能撤 要和真点撤销一致
  it.each([
    ["系统管理员", () => 系统管理员, true],
    ["销管副手", () => 销管副手, true],
    ["只读管理员兼副手", () => 只读副手, false],
    ["销售教练兼副手", () => 教练副手, false],
  ] as const)("%s：恢复后能撤 = %s，和真撤一致", async (_n, 谁, 能) => {
    const c = await 无效公海客户();
    expect(await 以(谁(), () => 恢复有效客户([c.id]))).toMatchObject({ ok: true, updated: 1, 能撤: 能 });
    expect((await 以(谁(), () => 标无效客户([c.id]))).ok).toBe(能);
    expect(await 无效了(c.id)).toBe(能);
  });
  it.each([
    ["系统管理员", () => 系统管理员, true],
    ["销管副手", () => 销管副手, true],
    ["只读管理员兼副手", () => 只读副手, true],
    ["销售教练兼副手", () => 教练副手, true],
    ["只读管理员非副手", () => 只读非副手, false],
    ["销售", () => 销售, false],
  ] as const)("%s：能恢复 = %s", async (_n, 谁, 能) => {
    const c = await 无效公海客户();
    const r = await 以(谁(), () => 恢复有效客户([c.id]));
    expect(r.ok).toBe(能);
    if (能) expect(r).toMatchObject({ updated: 1 });
    expect(await 无效了(c.id)).toBe(!能);
  });
});

describe("系统回收站恢复", () => {
  it.each([
    ["系统管理员", () => 系统管理员, true],
    ["销管副手", () => 销管副手, true],
    ["只读管理员兼副手", () => 只读副手, true],
    ["销售教练兼副手", () => 教练副手, true],
    ["只读管理员非副手", () => 只读非副手, false],
    ["销售", () => 销售, false],
  ] as const)("%s：能恢复 = %s", async (_n, 谁, 能) => {
    const c = await 回收站客户();
    const r = await 以(谁(), () => 恢复回收站("Customer", c.id));
    expect(r.ok).toBe(能);
    expect(await 在回收站(c.id)).toBe(!能);
  });
});

describe("别的写入口一条不放", () => {
  it.each([
    ["系统管理员", () => 系统管理员, true],
    ["销管副手", () => 销管副手, false],
    ["只读管理员兼副手", () => 只读副手, false],
    ["销售教练兼副手", () => 教练副手, false],
  ] as const)("彻底删：%s 能 = %s", async (_n, 谁, 能) => {
    const c = await 回收站客户();
    const r = await 以(谁(), () => 彻底删除回收站("Customer", c.id));
    expect(r.ok).toBe(能);
    expect(!!(await 看已删(() => prisma.customer.findUnique({ where: { id: c.id } })))).toBe(!能);
  });

  it.each([
    ["只读管理员兼副手", () => 只读副手],
    ["销售教练兼副手", () => 教练副手],
  ] as const)("领取：%s 不能", async (_n, 谁) => {
    const c = await 公海客户();
    const r = await 以(谁(), () => 领取([c.id]));
    expect(r.ok).toBe(false);
    expect(await prisma.customerPool.findUnique({ where: { customerId: c.id } })).not.toBeNull();
  });

  it.each([
    ["只读管理员兼副手", () => 只读副手],
    ["销售教练兼副手", () => 教练副手],
    ["销售", () => 销售],
  ] as const)("分配：%s 不能", async (_n, 谁) => {
    const c = await 公海客户();
    const r = await 以(谁(), () => 分配公海([c.id], 接手人.id));
    expect(r.ok).toBe(false);
    expect(await prisma.customerPool.findUnique({ where: { customerId: c.id } })).not.toBeNull();
  });

  it("只读管理员兼副手在恢复之外直接写客户照样被拦", async () => {
    const c = await 公海客户();
    await expect(以(只读副手, () => prisma.customer.update({ where: { id: c.id }, data: { name: "改名" } }))).rejects.toThrow("管理员只能看");
  });
});
