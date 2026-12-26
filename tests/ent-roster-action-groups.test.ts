/**
 * 客户中栏按「该做什么」分组（12-25 改版第 13 条）：归组先后、组头是全量数（超过每组上限也不少数）、不开客户回收不出那组
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 客户名单数据 } from "@/app/(app)/@pane/roster-data";
import { 归组 } from "@/lib/roster-groups";
import { 每组上限 } from "@/app/(app)/@pane/roster-group";

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
});

it("归组先后：回公海 > 重点 > 没聊 > 其他", () => {
  const 有 = new Set(["a"]), 无 = new Set<string>();
  expect([归组("a", 有, 有, 有), 归组("a", 无, 有, 有), 归组("a", 无, 无, 有), 归组("a", 无, 无, 无)]).toEqual(["3 天内回公海", "重点推进", "还没聊上", "其他"]);
});

describe("名单分组按全量数", () => {
  it("组头是全量数、每组最多摆上限位；重点的不再进「还没聊上」；没开客户回收不出回公海组", async () => {
    const u = await prisma.user.create({ data: { email: "d@x", name: "总管", title: "", role: "ADMIN", password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole: "director" } });
    mocks.user = { id: u.id, name: u.name, email: u.email, role: u.role, title: "", avatar: null };
    const 没聊数 = 每组上限 + 3;
    for (let i = 0; i < 没聊数; i++) await prisma.customer.create({ data: { name: `没聊${i}`, phone: `p${i}`, salesOwnerId: u.id } });
    const 重 = await prisma.customer.create({ data: { name: "重点客户", phone: "p-z", salesOwnerId: u.id } });
    await prisma.project.create({ data: { name: "项目", customerId: 重.id, ownerId: u.id, creatorId: u.id, level: "S" } });

    const { data } = await 以谁的身份(u.id, () => 客户名单数据());
    const 组 = data.分组!.全部;
    expect(组.map((g) => [g.s, g.n, g.rows.length])).toEqual([["重点推进", 1, 1], ["还没聊上", 没聊数, 每组上限]]);
    expect(组[0].rows[0].组).toBe("重点推进");
    expect(data.分组!.我的.map((g) => g.n)).toEqual([1, 没聊数]);
  });
});
