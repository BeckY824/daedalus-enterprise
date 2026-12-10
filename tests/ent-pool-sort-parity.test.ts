/**
 * 公海表头箭头排序对拍（E-1095）：同一批数据（含「没跟进过」的行、同刻的行、项目行）分别走
 * ① 库里 SQL 取段（取一段SQL）+ 和项目行合并（合并前于，读公海页_库里分页 同一份），② 内存筛排，
 * follow-asc / follow（降序，值不带后缀）/ pooled-asc 三种顺序必须完全一致（不只比 SQL 字符串）。
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { defaultClient as raw, prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 筛排, type 公海行 } from "@/lib/enterprise/unified-pool";
import { 取一段SQL, 拆排序, 键毫秒, 合并前于, type 客户行筛 } from "@/lib/enterprise/unified-pool-sql";

const 固定 = (天: number) => new Date(978307200000 + 天 * 86400000);
type 种子 = { 名: string; 跟进: number | null; 入池: number };
// 跟进有空、有同刻（c3 / c4 同一刻跟进，c5 / c6 同一刻入池）
const 种子们: 种子[] = [
  { 名: "c1", 跟进: 5, 入池: 9 },
  { 名: "c2", 跟进: null, 入池: 3 },
  { 名: "c3", 跟进: 7, 入池: 1 },
  { 名: "c4", 跟进: 7, 入池: 2 },
  { 名: "c5", 跟进: 2, 入池: 6 },
  { 名: "c6", 跟进: null, 入池: 6 },
  { 名: "c7", 跟进: 11, 入池: 4 },
];
// 项目行（内存里的，不进库）：一个没跟进、一个跟进和 c3 / c4 同刻、一个入池和 c5 / c6 同刻
const 项目们: { 名: string; 跟进: number | null; 入池: number }[] = [
  { 名: "p1", 跟进: null, 入池: 8 },
  { 名: "p2", 跟进: 7, 入池: 5 },
  { 名: "p3", 跟进: 1, 入池: 6 },
];

const iso = (d: number | null) => (d === null ? null : 固定(d).toISOString());
const 行 = (id: string, 种: "客户" | "项目", 跟: number | null, 池: number): 公海行 => ({
  id, 种, customerId: 种 === "客户" ? id.slice(2) : `cust-${id}`, projectId: 种 === "项目" ? id : null, 客户名: id, 项目名: null, 进程: null, 进程明细: null, 属性: "线索池",
  最后跟进: iso(跟), 入池时间: iso(池)!, 创建时间: iso(1)!, 类: "主动退回", 累计: 1, 入池原因: "", 快捷: "首次退回", 原负责人是我: false,
});

const id名: Record<string, string> = {};

beforeAll(async () => {
  await resetDb();
  const u = await prisma.user.create({ data: { email: "parity", name: "对拍", title: "", role: "ADMIN", password: "x" } });
  for (const s of 种子们) {
    const c = await prisma.customer.create({ data: { name: s.名, phone: "", salesOwnerId: u.id, lastFollowAt: s.跟进 === null ? null : 固定(s.跟进), createdAt: 固定(1) } });
    id名[c.id] = s.名;
    await raw.customerPool.create({ data: { customerId: c.id, userId: null, reason: "手动", at: 固定(s.入池) } });
  }
}, 60_000);
afterAll(async () => {
  await prisma.$disconnect();
});

/** 路径一：SQL 取客户段 + 与项目行合并（和 读公海页_库里分页 的落位同一个比法：先后以「前于」定） */
async function 库里路(排序: string): Promise<string[]> {
  const 筛 = { 商机: [], 订单: [], 排掉: [] } as unknown as 客户行筛;
  const q = 取一段SQL(筛, { 排序, 跳过: 0, 取几: 100 });
  const 段 = await raw.$queryRawUnsafe<{ id: string; k: unknown }[]>(q.sql, ...q.值);
  const { 键: 基 } = 拆排序(排序);
  const 前于 = 合并前于(排序);
  const 项目键 = (p: (typeof 项目们)[number]) => { const v = 基 === "follow" ? p.跟进 : p.入池; return v === null ? Number.NEGATIVE_INFINITY : 固定(v).getTime(); };
  const 客户段 = 段.map((x) => ({ k: 键毫秒(x.k), id: `c:${x.id}`, 名: id名[x.id] }));
  // 项目行进来时已是 筛排 排好的（读公海页_库里分页 里 项目筛.行），落位按这个序数
  const 项目序 = 筛排(项目们.map((p) => 行(p.名, "项目", p.跟进, p.入池)), { 排序 } as Parameters<typeof 筛排>[1]).行.map((r) => r.id);
  const 项目段 = 项目序.map((名) => 项目们.find((p) => p.名 === 名)!).map((p) => ({ k: 项目键(p), id: p.名, 名: p.名 }));
  // 取一页的落位：客户段本身已按 SQL 序，项目行逐个数前面有几个
  const 位 = new Map<string, number>();
  客户段.forEach((c, i) => 位.set(c.名, i + 项目段.filter((p) => 前于(p.k, p.id, c.k, c.id)).length));
  项目段.forEach((p, j) => 位.set(p.名, j + 客户段.filter((c) => 前于(c.k, c.id, p.k, p.id)).length));
  return [...位].sort((a, b) => a[1] - b[1]).map(([名]) => 名);
}

/** 路径二：全部行在内存里筛排 */
function 内存路(排序: string): string[] {
  const 全 = [
    ...Object.entries(id名).map(([id, 名]) => ({ 名, r: 行(`c:${id}`, "客户", 种子们.find((s) => s.名 === 名)!.跟进, 种子们.find((s) => s.名 === 名)!.入池) })),
    ...项目们.map((p) => ({ 名: p.名, r: 行(p.名, "项目", p.跟进, p.入池) })),
  ];
  const 名of = new Map(全.map((x) => [x.r.id, x.名]));
  return 筛排(全.map((x) => x.r), { 排序 } as Parameters<typeof 筛排>[1]).行.map((r) => 名of.get(r.id)!);
}

describe("公海排序：库里取段 + 合并 与 内存筛排 顺序一致", () => {
  for (const 排序 of ["follow-asc", "follow", "pooled-asc", "pooled"]) {
    it(排序, async () => {
      const 库 = await 库里路(排序);
      expect(库).toHaveLength(种子们.length + 项目们.length);
      expect(库).toEqual(内存路(排序));
    });
  }
  it("升降序里没跟进过的都排最后（防止对拍两边同错）", async () => {
    for (const 排序 of ["follow-asc", "follow"]) {
      const 库 = await 库里路(排序);
      expect(库.slice(-3).sort()).toEqual(["c2", "c6", "p1"]);
    }
  });
});
