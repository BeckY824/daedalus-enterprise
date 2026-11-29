/**
 * SQLite 参数上限（P2029）静态守卫：`in:` / `notIn:` 后面接变量（不是写死的数组）的写法只减不增。
 *
 * 为什么：SQLite 一句最多 999 个参数，`in: ids` 的 ids 长到过线就整页报 P2029（11-03 B2-3、F-057）。
 * 数组长度不定的 in / notIn 必须经 src/lib/sql-chunk.ts 的 分段查 / 分段写 / 分片（回调里的段变量不算违规）。
 *
 * 规则：
 *   1. src 下每个文件「in:/notIn: 后接变量」的行数不许超过 sql-chunk-baseline.json 里记的数；名单里没有的文件 = 0
 *   2. 减少了（含换成 helper）就把基线改小（棘轮），0 的那行删掉；文件名按字母排序
 * 真要加：ids 一定很短（取自一个固定的小集合、上游已有 take 上限）也先走 helper；确实不能走，在同一文件里换掉等量旧写法，并在 PR 里说明。
 * 基线里的老写法，改到所在函数时顺手换成 helper，不专门排期。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import 基线 from "./sql-chunk-baseline.json";

const 源 = path.join(__dirname, "..", "src");

function 所有ts(dir: string): string[] {
  const out: string[] = [];
  for (const n of fs.readdirSync(dir)) {
    const p = path.join(dir, n);
    if (fs.statSync(p).isDirectory()) {
      if (n !== "generated") out.push(...所有ts(p));
    } else if (/\.tsx?$/.test(n) && !/\.d\.ts$/.test(n)) out.push(p);
  }
  return out;
}

/** 允许的段变量：分段查 / 分段写 回调参数、for (const x of 分片(...)) 的 x（只认同一行） */
function 段变量们(行们: string[]): Set<string> {
  const 们 = new Set<string>();
  for (const l of 行们) {
    if (/分段[查写]\s*\(/.test(l)) for (const m of l.matchAll(/\(\s*([\p{L}_$][\p{L}\p{N}_$]*)\s*\)\s*=>/gu)) 们.add(m[1]);
    for (const m of l.matchAll(/for\s*\(\s*const\s+([\p{L}_$][\p{L}\p{N}_$]*)\s+of\s+分片\s*\(/gu)) 们.add(m[1]);
  }
  return 们;
}

/** 数一个文件里「in:/notIn: 后面不是 [ 开头的数组字面量」的行（同一行多处算一行），段变量和注释不算 */
export function 数(s: string): number {
  const 净 = s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, "")).split("\n").map((l) => l.replace(/^\s*\/\/.*$/, ""));
  const 段们 = 段变量们(净);
  let n = 0;
  for (const l of 净) {
    let 违 = false;
    for (const m of l.matchAll(/(?<![\p{L}\p{N}_$.])(?:in|notIn)\s*:\s*([^\s,}\n][^,}\n]*)/gu)) {
      const 后 = m[1].trim();
      if (后.startsWith("[")) continue;
      if (/^["'`]/.test(后)) continue;
      const 名 = /^([\p{L}_$][\p{L}\p{N}_$]*)\s*$/u.exec(后)?.[1];
      if (名 && 段们.has(名)) continue;
      违 = true;
    }
    if (违) n++;
  }
  return n;
}

describe("in/notIn 数组须经分段 helper（P2029 守卫）", () => {
  const 现在 = new Map<string, number>();
  for (const f of 所有ts(源)) {
    const n = 数(fs.readFileSync(f, "utf8"));
    if (n) 现在.set(path.relative(源, f).replaceAll("\\", "/"), n);
  }
  const 记 = 基线 as Record<string, number>;

  it("检测器自测：字面量、段变量、注释不算；变量、表达式算", () => {
    expect(数("where: { id: { in: [a, b] } }")).toBe(0);
    expect(数("where: { id: { in: ids } }")).toBe(1);
    expect(数("where: { id: { notIn: ids.slice(0, 9) } }")).toBe(1);
    expect(数("// where: { id: { in: ids } }")).toBe(0);
    expect(数("const r = await 分段查(ids, (段) => db.x.findMany({ where: { id: { in: 段 } } }));")).toBe(0);
    expect(数("const r = await 分段查(ids, (段) => db.x.findMany({ where: { id: { in: ids } } }));")).toBe(1);
    expect(数("for (const 段 of 分片(ids)) { db.x.findMany({ where: { id: { in: 段 } } }); }")).toBe(0);
    expect(数("where: { id: { in: 段 } }")).toBe(1);
    expect(数("const min: number = 1; where: { min: 3 }")).toBe(0);
  });

  it("没有哪个文件比基线多（新文件基线是 0）", () => {
    const 多: string[] = [];
    for (const [f, n] of 现在) if (n > (记[f] ?? 0)) 多.push(`${f}: ${n}（基线 ${记[f] ?? 0}）`);
    expect(多, `这些文件新加了 in:/notIn: 接变量的写法：数组可能过 999 个就走 src/lib/sql-chunk.ts 的 分段查 / 分段写 / 分片（P2029）：\n${多.join("\n")}`).toEqual([]);
  });

  it("减少了就把基线改小（棘轮收紧）", () => {
    const 少: string[] = [];
    for (const [f, n] of Object.entries(记)) {
      const 实 = 现在.get(f) ?? 0;
      if (实 < n) 少.push(`${f}: ${n} → ${实}`);
    }
    expect(少, `这些文件的写法少了，把 tests/sql-chunk-baseline.json 对应的数改小（0 就删掉那一行）：\n${少.join("\n")}`).toEqual([]);
  });

  it("基线按文件名排序，方便合并", () => {
    const k = Object.keys(记);
    expect(k).toEqual([...k].sort());
  });
});
