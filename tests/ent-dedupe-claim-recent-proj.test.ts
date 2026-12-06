/**
 * 查重领取挑「最近的公海项目 / 最近的在推项目」要排掉回收站里的项目（看全部 只去限定、不去软删，这里钉住）：
 *   - 客户名下一条已删的公海项目（进公海更晚）+ 一条没删的 → 取没删那条；全删了 → null
 *   - 在推项目同理：已删的不算，全删了 → null
 * 时钟注入：基准取 Date.now()，偏移算出各项目时间，不写死日历日期
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import { 最近的公海项目, 最近的在推项目 } from "@/lib/enterprise/dedupe-claim";

let 基: number;
let cid: string;
let 负责: string;
const 时 = (偏移分: number) => new Date(基 + 偏移分 * 60_000);

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.useFakeTimers({ toFake: ["Date"] });
  基 = Date.now();
  vi.setSystemTime(基);
  负责 = (await prisma.user.create({ data: { email: "own@x", name: "负责人", title: "", role: "SALES", password: "x" } })).id;
  cid = (await prisma.customer.create({ data: { name: "测试客户公司", phone: "", salesOwnerId: 负责 } })).id;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(async () => { await prisma.$disconnect(); });

async function 公海项(name: string, pooledAt: Date, 删: boolean) {
  return prisma.project.create({ data: { name, customerId: cid, ownerId: "", creatorId: 负责, pooledAt, ...(删 ? { deletedAt: 时(1) } : {}) } });
}
async function 在推项(name: string, createdAt: Date, 删: boolean) {
  return prisma.project.create({ data: { name, customerId: cid, ownerId: 负责, creatorId: 负责, createdAt, ...(删 ? { deletedAt: 时(1) } : {}) } });
}

describe("最近的公海项目：排掉回收站里的", () => {
  it("已删的进公海更晚、没删的更早 → 取没删的", async () => {
    const 活 = await 公海项("活的", 时(-60), false);
    await 公海项("删的", 时(-10), true);
    expect(await 最近的公海项目(prisma, cid)).toEqual({ id: 活.id, name: "活的" });
  });
  it("全删了 → null", async () => {
    await 公海项("删甲", 时(-60), true);
    await 公海项("删乙", 时(-10), true);
    expect(await 最近的公海项目(prisma, cid)).toBeNull();
  });
});

describe("包在 看已删 里（回收站视图）也不能把已删的当成要挂的项目", () => {
  it("公海项目：已删的更晚也取没删的；在推项目同理", async () => {
    const 活 = await 公海项("活的", 时(-60), false);
    await 公海项("删的", 时(-10), true);
    const 推 = await 在推项("在推活", 时(-60), false);
    await 在推项("在推删", 时(-10), true);
    expect(await 看已删(() => 最近的公海项目(prisma, cid))).toEqual({ id: 活.id, name: "活的" });
    expect(await 看已删(() => prisma.$transaction((tx) => 最近的在推项目(tx, cid, 负责)))).toBe(推.id);
  });
});

describe("最近的在推项目：排掉回收站里的", () => {
  it("已删的建得更晚 → 取没删的；全删了 → null", async () => {
    const 活 = await 在推项("活的", 时(-60), false);
    await 在推项("删的", 时(-10), true);
    expect(await prisma.$transaction((tx) => 最近的在推项目(tx, cid, 负责))).toBe(活.id);
    await prisma.project.update({ where: { id: 活.id }, data: { deletedAt: 时(1) } });
    expect(await prisma.$transaction((tx) => 最近的在推项目(tx, cid, 负责))).toBeNull();
  });
});
