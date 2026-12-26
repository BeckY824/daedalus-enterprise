/**
 * 公海按评级排的取行一句（T-1176）：顺评级表索引取、逐位算键两种写法（走哪种见 unified-pool-sql.ts 走评级索引），
 * 次序、条数、翻页都要等于同一套口径：级 → 分 → 入池新的在前 → 客户 id；没评级的、打码的两个方向都在最后。
 * 参照次序在这里用 JS 另排（筛出哪些人沿用按入池时间取的那一句）。纯内存 node:sqlite，不碰 Prisma。
 */
import { describe, expect, it } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { 取一段SQL, type 客户行筛 } from "@/lib/enterprise/unified-pool-sql";

const { DatabaseSync: 库类 } = process.getBuiltinModule("node:sqlite") as typeof import("node:sqlite");

type 评 = { 级: "A" | "B" | "C"; 分: number };

/** 固定种子造 160 位：分值少、入池时刻密（同分、同一秒不同毫秒、同一毫秒都有） */
function 造库(): { db: DatabaseSync; ids: string[]; 评级: Map<string, 评>; 入池: Map<string, number> } {
  let 种 = 7;
  const 取 = (n: number) => Math.floor(((种 = (种 * 1103515245 + 12345) % 2147483648) / 2147483648) * n);
  const db = new 库类(":memory:");
  db.exec(`
    CREATE TABLE "Customer"(id TEXT PRIMARY KEY,name TEXT,shortName TEXT,customerNo TEXT,channelId TEXT,"deletedAt" INTEGER,"lastFollowAt" INTEGER,"createdAt" INTEGER,"poolReturns" INTEGER,"poolInvalidAt" INTEGER);
    CREATE TABLE "CustomerPool"("customerId" TEXT PRIMARY KEY,"at" INTEGER,"reason" TEXT,"phoneIncomplete" INTEGER,"userId" TEXT);
    CREATE TABLE "Project"(id TEXT PRIMARY KEY,"customerId" TEXT,"deletedAt" INTEGER,"historyHideAt" INTEGER,"poolTagAt" INTEGER,"pooledAt" INTEGER);
    CREATE TABLE "ProjectMember"("projectId" TEXT,"userId" TEXT,"inviteStatus" TEXT);
    CREATE TABLE "CustomerOwnerLog"("customerId" TEXT,kind TEXT,"fromOwnerId" TEXT);
    CREATE VIRTUAL TABLE "CustomerSearch" USING fts5(cid UNINDEXED,name,tokenize='trigram');
    CREATE TABLE "CustomerPoolRating"("customerId" TEXT PRIMARY KEY,grade TEXT,score INTEGER);
    CREATE INDEX "CustomerPoolRating_grade_score_idx" ON "CustomerPoolRating"("grade","score");`);
  const ids: string[] = [];
  const 评级 = new Map<string, 评>();
  const 入池 = new Map<string, number>();
  for (let i = 0; i < 160; i++) {
    const id = `k${取(1000)}-${i}`;
    const 名 = `${取(2) ? "农业科技" : "商贸"}公司${i}`;
    const at = 取(2) ? 取(20) * 1000 : 取(20000);
    ids.push(id);
    入池.set(id, at);
    db.prepare(`INSERT INTO "Customer" VALUES(?,?,null,null,?,null,?,?,?,?)`).run(id, 名, 取(5) ? "q1" : "q2", 取(3) ? 取(1000) : null, i, 取(3), 取(15) ? null : 1);
    db.prepare(`INSERT INTO "CustomerSearch" VALUES(?,?)`).run(id, 名);
    db.prepare(`INSERT INTO "CustomerPool" VALUES(?,?,?,?,?)`).run(id, at, ["主动退回", "30 天没跟进，自动放进公海"][取(2)], 取(2), 取(3) ? "u1" : null);
    if (取(6)) {
      const x = 取(10);
      const r: 评 = { 级: x < 1 ? "A" : x < 4 ? "B" : "C", 分: 取(4) };
      评级.set(id, r);
      db.prepare(`INSERT INTO "CustomerPoolRating" VALUES(?,?,?)`).run(id, r.级, r.分);
    }
  }
  return { db, ids, 评级, 入池 };
}

const { db, ids, 评级, 入池 } = 造库();
const 取 = (q: { sql: string; 值: unknown[] }) => (db.prepare(q.sql).all(...(q.值 as string[])) as { id: string }[]).map((r) => r.id);
const 词 = (w: string, 走名单 = false) => ({ 名: `*${w}*`, 项目对上: [], 索引式: 走名单 ? `"${w}"` : null, 编号: null, 整号: null });
const 级序 = { A: 3, B: 2, C: 1 } as const;

function 参照(集: string[], 升: boolean, 打码: readonly string[] | "全部"): string[] {
  const 键 = (id: string) => (打码 === "全部" || 打码.includes(id) ? undefined : 评级.get(id));
  return [...集].sort((a, b) => {
    const x = 键(a), y = 键(b);
    if (!x !== !y) return x ? -1 : 1;
    if (x && y) {
      const 差 = 级序[y.级] - 级序[x.级] || y.分 - x.分;
      if (差) return 升 ? -差 : 差;
    }
    return 入池.get(b)! - 入池.get(a)! || (a < b ? -1 : 1);
  });
}

type 选项 = Partial<Parameters<typeof 取一段SQL>[1]>;
const 场: [string, Partial<客户行筛>, 选项?][] = [
  ["全部", {}],
  ["来源", { 来源: "q2" }],
  ["短关键词", { 词: [词("农业")] }],
  ["长关键词", { 词: [词("农业科技", true)] }],
  ["跟进", { 跟进: { 从没: true } }],
  ["号码不全", { 号码不全: true }],
  ["首次退回", {}, { 快捷: "首次退回" }],
  ["超时回收", {}, { 快捷: "超时回收" }],
  ["线索池", {}, { 属性: "线索池" }],
  ["订单池", {}, { 属性: "订单池" }],
];

describe("按评级排：两种写法次序和条数一样", () => {
  const 打码们: (readonly string[] | "全部")[] = [[], ids.filter((_, i) => i % 5 === 0), "全部"];
  it.each(场)("%s：各级、升降序、打码、翻页", (_名, f, o = {}) => {
    for (const 级 of [undefined, "A", "B", "C"] as const)
      for (const 打码 of 打码们)
        for (const 排序 of ["rating", "rating-asc"]) {
          // 只看某一级时看不到评级的人整个不算（打码名单进排掉，全打码给空）
          const 筛: 客户行筛 = { 商机: ids.slice(0, 40), 订单: ids.slice(40, 46), 排掉: ids.slice(0, 3), 显示历史导入: true, ...f,
            ...(级 ? { 评级: 级, 评级不给: 打码 === "全部" } : {}) };
          if (级 && 打码 !== "全部") 筛.排掉 = [...筛.排掉, ...打码];
          const 集 = 取(取一段SQL(筛, { ...o, 排序: "pooled", 跳过: 0, 取几: 999 }));
          const 应 = 参照(集, 排序 === "rating-asc", 打码);
          const 页: string[] = [];
          for (let 跳过 = 0; 跳过 < 应.length + 17; 跳过 += 17) 页.push(...取(取一段SQL(筛, { ...o, 排序, 跳过, 取几: 17, 打码 })));
          expect(页, `${级 ?? "不筛级"} ${排序}`).toEqual(应);
        }
  });

  it("走哪种写法：只看 A、没带条件、公海大头的前几页顺索引取，其余逐位算键", () => {
    const 走索引 = (f: Partial<客户行筛>, o: 选项 = {}) =>
      取一段SQL({ 商机: [], 订单: [], 排掉: [], ...f }, { 排序: "rating", 跳过: 0, 取几: 50, ...o }).sql.includes("INDEXED BY");
    expect([走索引({}), 走索引({}, { 属性: "线索池" }), 走索引({}, { 快捷: "首次退回" }), 走索引({ 评级: "A", 来源: "q1" })]).toEqual([true, true, true, true]);
    expect([走索引({ 评级: "B", 来源: "q1" }), 走索引({}, { 属性: "线索池", 跳过: 1050 }), 走索引({ 来源: "q1" }), 走索引({ 评级: "C", 号码不全: true }), 走索引({ 词: [词("农业")] }), 走索引({}, { 属性: "订单池" }), 走索引({}, { 快捷: "超时回收" })])
      .toEqual([false, false, false, false, false, false, false]);
  });
});
