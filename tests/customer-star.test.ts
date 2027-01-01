/** T-0553 客户星标：不限数量、带时刻、点灭留痕、重复点不互相翻掉、老收藏迁移不丢不重 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting } from "@/lib/settings";
import { 切换收藏 } from "@/actions/favorite-actions";
import { 收藏了吗 } from "@/lib/enterprise/favorites";

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
const 视图 = { 中: false };
vi.mock("@/lib/biz-core/view-as", async (原) => ({ ...(await 原<object>()), 正在切换视图: async () => 视图.中 }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "u1", name: "测试员", email: "t", role: "ADMIN", title: "" }) }));

beforeEach(async () => {
  await resetDb();
  视图.中 = false;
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
/** 这几位里现在亮着的（按给的次序）。走和客户页同一个读法：没搬过的老收藏这一下搬进来 */
const 亮着 = async (ids: string[]) => {
  const 出: string[] = [];
  for (const id of ids) if (await 收藏了吗("u1", id)) 出.push(id);
  return 出;
};

describe("客户星标", () => {
  it("不限数量", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const ids = await 造(10);
    for (const [i, id] of ids.entries()) {
      vi.setSystemTime(1_800_000_000_000 + i * 1000);
      await 切换收藏(id, true);
    }
    expect(await prisma.customerStar.count({ where: { openMark: 1 } })).toBe(10);
    expect(await 亮着(ids)).toEqual(ids);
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

  it("老收藏在本人第一次读时搬进来：次序不变、时刻留空、重读不重、点灭的不再从老键补", async () => {
    const ids = await 造(3);
    await setSetting("favorites:u1", [ids[2], ids[0], "没有这位", ids[1]]);
    expect(await 亮着([ids[2], ids[0], ids[1]])).toEqual([ids[2], ids[0], ids[1]]);
    expect((await prisma.customerStar.findMany({ orderBy: { oldRank: "asc" } })).map((r) => r.customerId)).toEqual([ids[2], ids[0], ids[1]]);
    expect(await prisma.customerStar.count()).toBe(3);
    expect((await prisma.customerStar.findMany()).every((r) => r.onAt === null)).toBe(true);
    await 切换收藏(ids[0], false);
    expect(await 亮着(ids)).toEqual([ids[1], ids[2]]);
    expect(await prisma.setting.findUnique({ where: { key: "favorites:u1" } })).not.toBeNull();
    expect(await prisma.setting.findUnique({ where: { key: "favorites-moved:u1" } })).not.toBeNull();
  });

  it("还没搬就先点星：老收藏先搬进来，点灭的那位不亮回来", async () => {
    const ids = await 造(2);
    await setSetting("favorites:u1", ids);
    expect(await 切换收藏(ids[0], false)).toEqual({ ok: true, 收藏了: false });
    expect(await 亮着(ids)).toEqual([ids[1]]);
  });

  it("两个窗口同时第一次读：不重不丢", async () => {
    const ids = await 造(3);
    await setSetting("favorites:u1", ids);
    expect(await Promise.all([收藏了吗("u1", ids[0]), 收藏了吗("u1", ids[1])])).toEqual([true, true]);
    expect(await prisma.customerStar.count()).toBe(3);
  });

  it("切换视图看别人：没搬过的直接读老键，不替他写库", async () => {
    const ids = await 造(2);
    await setSetting("favorites:u1", [ids[1], ids[0]]);
    视图.中 = true;
    expect(await 亮着(ids)).toEqual(ids);
    expect(await prisma.customerStar.count()).toBe(0);
    expect(await prisma.setting.findUnique({ where: { key: "favorites-moved:u1" } })).toBeNull();
  });

  it("客户删了又恢复，星还在", async () => {
    const [id] = await 造(1);
    await 切换收藏(id, true);
    await prisma.customer.update({ where: { id }, data: { deletedAt: new Date() } });
    await prisma.customer.update({ where: { id }, data: { deletedAt: null } });
    expect(await 收藏了吗("u1", id)).toBe(true);
  });
});
