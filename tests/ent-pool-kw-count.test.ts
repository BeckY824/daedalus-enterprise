/**
 * 1216 公海关键词搜索提速：带关键词的各组数（1）默认隐藏生效时一句出「默认各组 + 被隐藏数」，和原来「默认、开关打开各数一遍再相减」逐组一样；
 * （2）进短时缓存，只认公海那几张表的写（不相干的表写了仍命中，Project 写了作废）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 包含模式 } from "@/lib/search-keyword";
import { 分组数SQL, type 客户行筛 } from "@/lib/enterprise/unified-pool-sql";
import { 现数分组, 现数分组带隐 } from "@/lib/enterprise/pool-kw-count";
import { 测试里开公海分组缓存, 公海分组缓存统计 } from "@/lib/enterprise/pool-count-cache";

// 固定时刻（同 ent-pool-cache-random 的钟0），其余按它推算，不依赖日历日期
const 钟0 = 1_700_000_000_000;
const 前 = new Date(钟0 - 26 * 86400_000);
const 标 = new Date(钟0);
let 负责 = "";
let 序 = 0;

async function 公海客户(name: string, 隐: boolean) {
  const id = (await prisma.customer.create({ data: { name, phone: "", salesOwnerId: 负责, lastFollowAt: 前 } })).id;
  await raw.customerPool.create({ data: { customerId: id, userId: null, reason: "手动", at: 前 } });
  if (隐) await raw.project.create({ data: { name: `项目${++序}`, customerId: id, ownerId: 负责, creatorId: 负责, pooledAt: 前, historyHideAt: 标 } });
  return id;
}
const 筛 = (补: Partial<客户行筛> = {}): 客户行筛 => ({ 商机: [], 订单: [], 排掉: [], 词: [{ 名: 包含模式("甲", true), 项目对上: [], 索引式: null }], ...补 });
const 老办法 = async (f: 客户行筛) => {
  const 数 = async (x: 客户行筛) => { const q = 分组数SQL(x); return (await raw.$queryRawUnsafe<{ 属性: string; 快捷: string | null; 不全: number | bigint | null; n: number | bigint }[]>(q.sql, ...q.值)).map((r) => ({ ...r, 不全: r.不全 === null ? null : Number(r.不全), n: Number(r.n) })); };
  const 默认 = await 数({ ...f, 显示历史导入: false });
  const 全 = await 数({ ...f, 显示历史导入: true });
  const 合 = (xs: { n: number }[]) => xs.reduce((a, g) => a + g.n, 0);
  return { 默认, 隐藏数: Math.max(0, 合(全) - 合(默认)) };
};
const 键 = (r: { 属性: string; 快捷: string | null; 不全: unknown }) => JSON.stringify([r.属性, r.快捷, r.不全 === null ? null : Number(r.不全)]);
const 归一 = (xs: { 属性: string; 快捷: string | null; 不全: number | bigint | null; n: number | bigint }[]) => xs.map((r) => ({ k: 键(r), n: Number(r.n) })).sort((a, b) => (a.k < b.k ? -1 : 1));

beforeEach(async () => {
  await resetDb();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  负责 = (await prisma.user.create({ data: { email: "kw-boss", name: "老板", title: "", role: "ADMIN", password: "x" } })).id;
  await 公海客户("甲一", false); await 公海客户("甲二", true); await 公海客户("甲三", true); await 公海客户("乙四", true);
});
afterEach(() => { 测试里开公海分组缓存(false); vi.unstubAllEnvs(); });

describe("带关键词的各组数", () => {
  it("一句出默认各组 + 被隐藏数，和默认、开关打开各数一遍再相减逐组一样", async () => {
    const f = 筛();
    const 旧 = await 老办法(f);
    const 新 = await 现数分组带隐(f);
    expect(旧.隐藏数).toBe(2);
    expect(新.隐藏数).toBe(旧.隐藏数);
    expect(归一(新.默认)).toEqual(归一(旧.默认));
    // 不带隐藏的那一份（开关打开）也不变
    const 全 = await 现数分组({ ...f, 显示历史导入: true });
    expect(全.reduce((a, g) => a + Number(g.n), 0)).toBe(3);
  });

  it("进缓存：不相干的表写了仍命中，Project 写了作废", async () => {
    测试里开公海分组缓存(true);
    const f = 筛({ 显示历史导入: true });
    await 现数分组(f);
    const 前统计 = 公海分组缓存统计();
    await prisma.auditLog.create({ data: { userId: 负责, userName: "x", action: "update", entity: "Bench", summary: "b" } as never });
    await 现数分组(f);
    expect(公海分组缓存统计().命中).toBe(前统计.命中 + 1);
    await 公海客户("甲五", false);
    const 数 = await 现数分组(f);
    expect(数.reduce((a, g) => a + Number(g.n), 0)).toBe(4);
  });
});
