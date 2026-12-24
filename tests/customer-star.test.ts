/** T-0553 客户星标：不限数量、带时刻、点灭留痕、重复点不互相翻掉、老收藏迁移不丢不重 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting } from "@/lib/settings";
import { 切换收藏 } from "@/app/(app)/favorites";
import { 读收藏, 收藏了吗 } from "@/lib/favorites";

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "u1", name: "测试员", email: "t", role: "ADMIN", title: "" }) }));

beforeEach(async () => {
  await resetDb();
  await prisma.user.create({ data: { id: "u1", email: "t", name: "测试员", title: "", role: "ADMIN", password: "x" } });
});
afterEach(() => vi.useRealTimers());
afterAll(async () => {
  await prisma.$disconnect();
});

const 造 = async (n: number) => {
  const ids: string[] = [];
  for (let i = 0; i < n; i++) ids.push((await prisma.customer.create({ data: { name: `客户${i}`, phone: "", salesOwnerId: "u1" } })).id);
  return ids;
};
const 搬 = async () => {
  const sql = readFileSync("migrations/20261224100000-customer-star.sql", "utf8");
  await prisma.$executeRawUnsafe(sql.slice(sql.indexOf("INSERT OR IGNORE")));
};

describe("客户星标", () => {
  it("不限数量；左栏只给最近点亮的 8 位", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const ids = await 造(10);
    for (const [i, id] of ids.entries()) {
      vi.setSystemTime(1_800_000_000_000 + i * 1000);
      await 切换收藏(id, true);
    }
    expect(await prisma.customerStar.count({ where: { openMark: 1 } })).toBe(10);
    expect((await 读收藏("u1")).map((x) => x.id)).toEqual(ids.slice(2).reverse());
  });

  it("重复点亮只有一行；点灭留时刻；再点亮另起一行", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(1_800_000_000_000);
    const [id] = await 造(1);
    await Promise.all([切换收藏(id, true), 切换收藏(id, true)]);
    expect(await prisma.customerStar.count()).toBe(1);
    vi.setSystemTime(1_800_000_001_000);
    expect(await 切换收藏(id, false)).toEqual({ ok: true, 收藏了: false });
    expect(await 收藏了吗("u1", id)).toBe(false);
    await 切换收藏(id);
    const 行 = await prisma.customerStar.findMany({ orderBy: { id: "asc" } });
    expect(行.map((r) => [r.openMark, r.onAt?.getTime(), r.offAt?.getTime() ?? null])).toEqual([
      [null, 1_800_000_000_000, 1_800_000_001_000],
      [1, 1_800_000_001_000, null],
    ]);
  });

  it("老收藏迁移：次序不变、时刻留空、重跑不重、点灭的不回来", async () => {
    const ids = await 造(3);
    await setSetting("favorites:u1", [ids[2], ids[0], "没有这位", ids[1]]);
    await 搬();
    await 搬();
    expect(await prisma.customerStar.count()).toBe(3);
    expect((await 读收藏("u1")).map((x) => x.id)).toEqual([ids[2], ids[0], ids[1]]);
    expect((await prisma.customerStar.findMany()).every((r) => r.onAt === null)).toBe(true);
    await 切换收藏(ids[0], false);
    await 搬();
    expect((await 读收藏("u1")).map((x) => x.id)).toEqual([ids[2], ids[1]]);
  });

  it("删除的看不到、恢复后星还在", async () => {
    const [id] = await 造(1);
    await 切换收藏(id, true);
    await prisma.customer.update({ where: { id }, data: { deletedAt: new Date() } });
    expect(await 读收藏("u1")).toEqual([]);
    await prisma.customer.update({ where: { id }, data: { deletedAt: null } });
    expect((await 读收藏("u1")).map((x) => x.id)).toEqual([id]);
  });
});
