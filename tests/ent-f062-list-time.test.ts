/**
 * F-062 s3b：项目列表加载耗时。同一脚本、同一批数据，读项目列表跑 3 次。
 * 交回取中位数。不断言新字段，改前改后都能跑。
 */
import { afterAll, beforeAll, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "耗时", email: "f062-time", role: "SALES", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({
  ...(await 原<object>()),
  getCurrentUser: async () => mocks.user,
  requireUser: async () => mocks.user,
}));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 读项目列表 } from "@/lib/project/list";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";
import { 北京墙钟转时刻 } from "@/lib/project-core/time-fields";
import { beijingDay } from "@/lib/business-clock";

afterAll(async () => { await prisma.$disconnect(); });

const 墙 = (天: number) => `${beijingDay(new Date(Date.now() + 天 * 86_400_000))} 09:00`;

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  const id = (await prisma.user.create({ data: { email: "f062-time", name: "耗时", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole: "sales" } });
  mocks.user = { ...mocks.user, id };
  const 客户 = (await prisma.customer.create({ data: { name: "耗时客户", phone: "13900009901", salesOwnerId: id } })).id;
  for (let i = 0; i < 40; i++) {
    await prisma.project.create({
      data: {
        customerId: 客户, ownerId: id, creatorId: id, name: `耗时项目${i}`, phase: "线索", node: "潜客培育",
        nextStepAt: 北京墙钟转时刻(墙(2 + (i % 5))), nextStepText: "回访",
      },
    });
  }
  忘掉企业版范围();
}, 120_000);

it("读项目列表三次，打印每次毫秒和中位数", async () => {
  const 次: number[] = [];
  for (let i = 0; i < 3; i++) {
    const t0 = performance.now();
    const d = await 以谁的身份(mocks.user.id, () => 读项目列表(mocks.user, { pageSize: "100" }, 公海超时收回));
    次.push(Math.round(performance.now() - t0));
    expect(d.行.length).toBe(40);
  }
  const 中位数 = [...次].sort((a, b) => a - b)[1];
  console.log(`F062_LIST_MS ${JSON.stringify({ 次, 中位数 })}`);
}, 120_000);
