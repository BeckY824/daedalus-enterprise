import { it, expect, beforeEach, afterEach, vi } from "vitest";
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 无负责人占位Id } from "@/lib/no-owner-db";
import { 读公海页 } from "@/lib/enterprise/unified-pool-db";
import { 测试里开公海分组缓存 } from "@/lib/enterprise/pool-count-cache";
const 钟0 = 1_700_000_000_000;
beforeEach(async () => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(钟0)); await resetDb(); invalidateSettingsCache(); vi.stubEnv("CRM_ENTERPRISE", "1"); });
afterEach(() => { 测试里开公海分组缓存(false); vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); });
const 读 = 读公海页;
it(`改角色写完、范围还没忘掉时有人搜过，忘掉之后立刻按新范围`, async () => {
  const 人 = async (k: string, bizRole: string) => { const u = await prisma.user.create({ data: { email: k, name: k, title: "", role: "SALES", password: "x" } }); await prisma.entMember.create({ data: { userId: u.id, bizRole } }); return { id: u.id, name: k, email: k, role: "SALES", title: "", avatar: null }; };
  const 甲 = await 人("甲", "director"), 乙 = await 人("乙", "sales"); const 占 = await 无负责人占位Id(prisma);
  await setSetting("business", { projectMode: true }); await setSetting(规则.按组织看客户.key, true); invalidateSettingsCache(); 忘掉企业版范围(); 测试里开公海分组缓存(true);
  const c = await prisma.customer.create({ data: { name: "某客", phone: "", salesOwnerId: 占 } }); await prisma.customerPool.create({ data: { customerId: c.id, reason: "手动", at: new Date(钟0 - 86400_000) } });
  await prisma.project.create({ data: { name: "星河", customerId: c.id, ownerId: 乙.id, creatorId: 乙.id } });
  const 搜 = () => 以谁的身份(甲.id, async () => (await 读(甲 as never, { keyword: "星河" } as never, 1, 10)).总数);
  expect(await 搜()).toBe(1);
  await prisma.entMember.update({ where: { userId: 甲.id }, data: { bizRole: "sales" } });
  await 搜(); // 同一人另一个请求落在写完与忘掉之间
  忘掉企业版范围();
  expect(await 搜()).toBe(0);
});
