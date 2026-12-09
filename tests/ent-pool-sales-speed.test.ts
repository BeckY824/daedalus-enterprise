/**
 * 公海页销售角色提速（12-02）：回避圈拆三路、项目公海放回留痕按项目点名、项目公海候选走覆盖索引、属性名单进缓存 + 覆盖索引——口径不变，结果和改前一样。
 * 销售（回避的人）的公海页：负责人是他 / 客户留痕是他放的 / 项目留痕是他放的 三路都排掉；项目公海里他放回的项目看不到；总管理一个不少
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "x", email: "x@local", role: "SALES", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 读公海页 } from "@/lib/enterprise/unified-pool-db";
import { 测试里开公海分组缓存 } from "@/lib/enterprise/pool-count-cache";
import { 无负责人占位邮箱 } from "@/lib/pool";

const 前 = new Date("2026-11-14T00:00:00Z");
let 老板: { id: string; name: string; role: string };
let 小销: { id: string; name: string; role: string };
let 占位 = "";
let 序 = 0;

async function 公海客户(负责人: string | null = null) {
  const id = (await prisma.customer.create({ data: { name: `客户${++序}`, phone: "", salesOwnerId: 负责人 ?? 占位, poolPrevOwnerId: 负责人 ?? null } }) /* 回避只认列（E-417 包 2） */).id;
  await raw.customerPool.create({ data: { customerId: id, userId: null, reason: "手动", at: 前 } });
  return id;
}
async function 项目(customerId: string, 补: Record<string, unknown> = {}) {
  return (await raw.project.create({ data: { name: `项目${++序}`, customerId, ownerId: 占位, creatorId: 老板.id, pooledAt: 前, ...补 } })).id;
}
const 读 = (谁: { id: string; name: string; role: string }) => 以谁的身份(谁.id, () => 读公海页(谁, {}, 1, 50, undefined, {}));
const 行们 = (页: Awaited<ReturnType<typeof 读>>) => 页.行.map((r) => (r.种 === "客户" ? r.customerId : r.项目名 ?? r.id)).sort();

beforeEach(async () => {
  // E-978 冷却按进公海时刻算：固定「现在」= 种子时刻后几天，别随真实时间滑出 90 天
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(前.getTime() + 3 * 86400000));
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const b = await prisma.user.create({ data: { email: "boss", name: "老板", title: "", role: "ADMIN", password: "x" } });
  const s = await prisma.user.create({ data: { email: "xiao", name: "小销", title: "", role: "SALES", password: "x" } });
  占位 = (await prisma.user.create({ data: { email: 无负责人占位邮箱, name: "占位", title: "", role: "SALES", password: "x" } })).id;
  老板 = { id: b.id, name: b.name, role: "ADMIN" };
  小销 = { id: s.id, name: s.name, role: "SALES" };
  await prisma.entMember.create({ data: { userId: b.id, bizRole: "director" } });
  await prisma.entMember.create({ data: { userId: s.id, bizRole: "sales" } });
  await setSetting("business", { projectMode: true });
});
afterEach(() => {
  vi.useRealTimers();
  测试里开公海分组缓存(false);
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

describe("销售的公海页：回避三路 + 项目公海", () => {
  it("负责人是他 / 客户留痕 / 项目留痕三路排掉，项目公海里他放回的项目看不到，总管理全看得到；开着缓存也一样", async () => {
    const 负责 = await 公海客户(小销.id);
    const 客户留痕 = await 公海客户();
    await raw.customerOwnerLog.create({ data: { customerId: 客户留痕, userId: 小销.id, fromOwnerId: 小销.id, toOwnerId: 占位, kind: "pool-release" } });
    await raw.customer.update({ where: { id: 客户留痕 }, data: { poolPrevOwnerId: 小销.id } }); // 回避只认列
    const 项目留痕 = await 公海客户();
    const p1 = await 项目(项目留痕);
    await raw.projectNodeLog.create({ data: { projectId: p1, userId: 小销.id, fromOwnerId: 小销.id, kind: "pool-release", toPhase: "线索", toNode: "潜客培育" } });
    await raw.customer.update({ where: { id: 项目留痕 }, data: { poolPrevOwnerId: 小销.id } }); // 回避只认列
    await raw.project.update({ where: { id: p1 }, data: { poolPrevOwnerId: 小销.id } });
    const 平 = await 公海客户();
    await 项目(平);
    // 项目公海：客户不在公海、项目在公海；一个是他放回的、一个不是
    const 客在外 = (await prisma.customer.create({ data: { name: "在外", phone: "", salesOwnerId: 占位 } })).id;
    const 他放 = await 项目(客在外, { name: "他放的", poolPrevOwnerId: 小销.id }); // 回避只认列
    await raw.projectNodeLog.create({ data: { projectId: 他放, userId: 小销.id, fromOwnerId: 小销.id, kind: "pool-release", toPhase: "线索", toNode: "潜客培育" } });
    const 客在外二 = (await prisma.customer.create({ data: { name: "在外二", phone: "", salesOwnerId: 占位 } })).id;
    await 项目(客在外二, { name: "别人放的" });
    for (const 开 of [false, true]) {
      测试里开公海分组缓存(开);
      const 他看 = await 读(小销);
      expect(行们(他看)).toEqual([平, "别人放的"].sort());
      expect(他看.总数).toBe(2);
      const 全 = await 读(老板);
      expect(行们(全)).toEqual([负责, 客户留痕, 项目留痕, 平, "他放的", "别人放的"].sort());
      expect(全.总数).toBe(6);
    }
  });
});
