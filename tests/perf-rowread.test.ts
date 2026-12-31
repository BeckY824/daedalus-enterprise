import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { 解析参数, 代入, 是读语句, 数行, 出预算, 比预算, 比倍数, 取最小, 重放读行数 } from "../scripts/perf/rowread.mjs";

// 读行数预算（T-0580）：全是假数据
describe("超预算和缺预算", () => {
  const 预算 = { scale: 1, pages: { 甲: 130, 乙: 130, 丁: 130, 戊: 130 } };
  it("超上限列页面、现值、上限；正好等于上限不算超", () => {
    expect(比预算({ 甲: { rows: 131 }, 乙: { rows: 130 } }, 预算, 1)).toEqual(["甲：读行数超了，现值 131，上限 130"]);
  });
  it("新页提示补预算；量不到、打不开不当成过也不当成 0", () => {
    const 出 = 比预算({ 丙: { rows: 5 }, 丁: { rows: null, why: "有查询重放不了" }, 戊: { rows: null, open: 500 } }, 预算, 1);
    expect(出).toEqual(["丙：预算里没有，请补（现值 5）", "丁：没量到（有查询重放不了）", "戊：打不开（500），没记行数"]);
  });
  it("数据倍数和预算对不上不比", () => {
    expect(比预算({ 甲: { rows: 1 } }, 预算, 10)[0]).toContain("没法比");
  });
  it("写预算 = 现值加 30%，没量到的页不写进去", () => {
    expect(出预算({ 甲: { rows: 101 }, 乙: { rows: null } }, 1)).toEqual({ scale: 1, pages: { 甲: 132 } });
  });
});

describe("量级对比", () => {
  it("超过 12 倍才列；正好 12 倍不列；任一边没量到单列", () => {
    const 小 = { 甲: { rows: 10 }, 乙: { rows: 10 }, 丙: { rows: null }, 丁: { rows: 0 } };
    const 大 = { 甲: { rows: 121 }, 乙: { rows: 120 }, 丙: { rows: 9 }, 丁: { rows: 50 }, 戊: { rows: 1 } };
    expect(比倍数(小, 大)).toEqual({ 超: [{ 页: "甲", 小: 10, 大: 121, 倍: 12.1 }, { 页: "丁", 小: 0, 大: 50, 倍: 50 }], 没比: ["丙", "戊"] });
  });
});

describe("取句和重放", () => {
  it("3 次取最小；有一次没量到整页算没量到；打不开不记行数", () => {
    const 重放 = (_: string, x: number | null) => (x === null ? { rows: null, why: "坏" } : { rows: x });
    expect(取最小("", { 甲: { 次: [9, 7, 8] }, 乙: { 次: [9, null, 8] }, 丙: { open: 404, 次: [] } }, 重放)).toEqual({ 甲: { rows: 7 }, 乙: { rows: null, why: "坏" }, 丙: { rows: null, open: 404 } });
  });
  it("Prisma 日志的参数：引号没转义、时间、null", () => {
    expect(解析参数('["x"\'y","1970-01-01 00:00:01 UTC",1,null,"a,b"]')).toEqual(["x\"'y", 1000, 1, null, "a,b"]);
  });
  it("代入跳过引号里的问号，个数不对就抛", () => {
    expect(代入("select '?', `a?` from t where b = ? and c = ?", ["o'k", null])).toBe("select '?', `a?` from t where b = 'o''k' and c = NULL");
    expect(() => 代入("select ?", [])).toThrow();
    expect(() => 代入("select 1", [1])).toThrow();
  });
  it("只重放读语句；临时排序树不算行", () => {
    expect(["SELECT 1", "with x as (select 1) select * from x", "UPDATE `t` SET a=1", "PRAGMA journal_mode"].map(是读语句)).toEqual([true, true, false, false]);
    expect(数行("|--SCAN t   (loops=1 rows=1000)\n|  `--SEARCH u USING INDEX i (a=?)  (loops=3 rows=6)\n`--USE TEMP B-TREE FOR ORDER BY  (loops=1 rows=1000)\n")).toBe(1006);
  });
  it("真重放：整表扫记全表行数；一条没记到不当成 0（机器的 sqlite3 不带扫描统计时只能报没量到）", () => {
    const 目录 = mkdtempSync(path.join(os.tmpdir(), "rowread-"));
    try {
      const 库 = path.join(目录, "t.db");
      execFileSync("sqlite3", [库, "create table t(a int); insert into t values(1),(2),(3),(4);"]);
      const 出 = 重放读行数(库, [{ q: "select a from t where a > ?", p: "[9]" }]);
      // macOS 自带的 sqlite3 一定带扫描统计：这里报没量到就是自检写坏了
      if (出.rows === null && process.platform !== "darwin") expect(出.why).toBe("这台机器的 sqlite3 不带扫描统计");
      else {
        expect(出.rows).toBe(4);
        expect(重放读行数(库, []).rows).toBeNull();
        expect(重放读行数(库, [{ q: "select nope from t", p: "[]" }]).why).toBe("有查询重放不了");
        // 夹着读不了的句子：读得了的照数，读不了的单独数个数；库里没建那个索引的不算（应用会换一句再查）
        const 好 = { q: "select a from t", p: "[]" };
        expect(重放读行数(库, [{ q: "select nope from t", p: "[]" }, 好])).toEqual({ rows: 4, 缺: 1 });
        expect(重放读行数(库, [{ q: "select a from t indexed by nope_idx", p: "[]" }, 好])).toEqual({ rows: 4 });
      }
    } finally {
      rmSync(目录, { recursive: true, force: true });
    }
  });
});
