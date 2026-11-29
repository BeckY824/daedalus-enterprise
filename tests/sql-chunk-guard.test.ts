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

const 标识 = "[\\p{L}_$][\\p{L}\\p{N}_$]*";

/** 取 s 从 start（指向一个开括号）起、配对括号内的文本；没配上返回到行尾 */
function 括内(s: string, start: number): string {
  let d = 0;
  for (let i = start; i < s.length; i++) {
    if ("([{".includes(s[i])) d++;
    else if (")]}".includes(s[i]) && --d === 0) return s.slice(start, i + 1);
  }
  return s.slice(start);
}

/** 这一行里允许的段变量：分段查 / 分段写 调用的第二个参数（回调）的带括号参数；只认同一行 */
function 段变量们(行: string): Set<string> {
  const 们 = new Set<string>();
  for (const m of 行.matchAll(/分段[查写]\s*\(/g)) {
    const 参 = 括内(行, m.index! + m[0].length - 1).slice(1);
    let d = 0, 逗 = -1;
    for (let i = 0; i < 参.length; i++) {
      if ("([{".includes(参[i])) d++;
      else if (")]}".includes(参[i])) d--;
      else if (参[i] === "," && d === 0) { 逗 = i; break; }
    }
    if (逗 < 0) continue;
    const 回 = new RegExp(`^\\s*(?:async\\s*)?\\(\\s*(${标识})\\s*(?::[^)]*)?\\)\\s*(?::[^=]*)?=>`, "u").exec(参.slice(逗 + 1));
    if (回) 们.add(回[1]);
  }
  return 们;
}

/** for (const x of 分片(...)) 的 x：只在这个循环体（没有花括号就是同一行）覆盖的行里算段变量。返回 行号 → 段变量们 */
function 循环段们(行们: string[]): Map<number, Set<string>> {
  const 出 = new Map<number, Set<string>>();
  const 全 = 行们.join("\n");
  const 行首: number[] = [];
  let o = 0;
  for (const l of 行们) { 行首.push(o); o += l.length + 1; }
  const 行号 = (pos: number) => { let k = 0; while (k + 1 < 行首.length && 行首[k + 1] <= pos) k++; return k; };
  for (const m of 全.matchAll(new RegExp(`for\\s*\\(\\s*const\\s+(${标识})\\s+of\\s+分片\\s*\\(`, "gu"))) {
    const 头尾 = m.index! + m[0].length - 1 + 括内(全.slice(m.index! + m[0].length - 1), 0).length; // 分片( ... ) 之后
    const 余 = 全.slice(头尾);
    const 括 = /^\s*\)\s*/.exec(余);
    const 体始 = 头尾 + (括 ? 括[0].length : 0);
    const 体末 = 全[体始] === "{" ? 体始 + 括内(全.slice(体始), 0).length : 全.indexOf("\n", 体始) < 0 ? 全.length : 全.indexOf("\n", 体始);
    for (let k = 行号(m.index!); k <= 行号(Math.max(体始, 体末 - 1)); k++) {
      if (!出.has(k)) 出.set(k, new Set());
      出.get(k)!.add(m[1]);
    }
  }
  return 出;
}

/** `in:` / `notIn:` 后面是数组字面量时：里面有展开（...）才算违规 */
function 字面量有展开(行: string, 开: number): boolean {
  return 括内(行, 开).includes("...");
}

/** 数一个文件里「in:/notIn: 后面是变量、表达式、含展开的数组」的行（同一行多处算一行），段变量和注释不算；`in:` 在行尾、值在下一行的也认 */
export function 数(s: string): number {
  const 净 = s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, "")).split("\n").map((l) => l.replace(/^\s*\/\/.*$/, ""));
  const 循环 = 循环段们(净);
  const 行们: { l: string; 循: Set<string> | undefined }[] = [];
  for (let i = 0; i < 净.length; i++) {
    let l = 净[i];
    const 循 = 循环.get(i);
    if (/(?<![\p{L}\p{N}_$.])(?:in|notIn)\s*:\s*$/u.test(l)) {
      let j = i + 1;
      while (j < 净.length && !净[j].trim()) j++;
      if (j < 净.length) { l = l + " " + 净[j].trim(); i = j; }
    }
    行们.push({ l, 循 });
  }
  let n = 0;
  for (const { l, 循 } of 行们) {
    const 段们 = 段变量们(l);
    for (const x of 循 ?? []) 段们.add(x);
    let 违 = false;
    for (const m of l.matchAll(/(?<![\p{L}\p{N}_$.])(?:in|notIn)\s*:\s*([^\s,}\n][^,}\n]*)/gu)) {
      const 后 = m[1].trim();
      if (后.startsWith("[")) {
        if (字面量有展开(l, m.index! + m[0].length - m[1].length)) 违 = true;
        continue;
      }
      if (/^["'`]/.test(后)) continue;
      const 名 = new RegExp(`^(${标识})\\s*$`, "u").exec(后)?.[1];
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
    expect(数("where: { id: { in: [...ids] } }")).toBe(1);
    expect(数("where: { id: { in: [...new Set(ids)] } }")).toBe(1);
    expect(数("where: { id: { notIn: [a, ...rest] } }")).toBe(1);
    expect(数("where: { id: { in: [a, b], notIn: [c] } }")).toBe(0);
    expect(数("where: { id: {\n  in:\n    ids,\n} }")).toBe(1);
    expect(数("where: { id: {\n  in:\n    [...ids],\n} }")).toBe(1);
    expect(数("where: { id: {\n  in:\n    [a, b],\n} }")).toBe(0);
    expect(数("const r = await 分段查(ids, (段) => f({ in: 段 }));\nconst 段 = ids.slice(0);\nf({ in: 段 });")).toBe(1);
    expect(数("const r = await 分段查(xs.map((p) => p.id), (段) => f({ in: p }));")).toBe(1);
    expect(数("const r = await 分段查(xs.map((p) => p.id), (段) => f({ in: 段 }));")).toBe(0);
    expect(数("const r = await 分段查(ids, 段 => f({ in: 段 }));")).toBe(1);
    expect(数("const r = await 分段写(ids, async (段) => db.x.updateMany({ where: { id: { in: 段 } } }));")).toBe(0);
    expect(数("for (const 段 of 分片(ids)) {\n  f({ in: 段 });\n}\nf({ in: 段 });")).toBe(1);
    expect(数("for (const 段 of 分片(ids, 400)) {\n  if (x) {\n    f({ in: 段 });\n  }\n}")).toBe(0);
    expect(数("for (const 段 of 分片(ids)) f({ in: 段 });")).toBe(0);
    expect(数("const min: number = 1; where: { min: 3 }")).toBe(0);
  });

  it("没有哪个文件比基线多（新文件基线是 0）", () => {
    const 多: string[] = [];
    for (const [f, n] of 现在) if (n > (记[f] ?? 0)) 多.push(`${f}: ${n}（基线 ${记[f] ?? 0}）`);
    expect(多, `这些文件新写了 in: / notIn: 后面接变量的查询（数组过 999 个会报 P2029、整页打不开）。改成 分段查(ids, (段) => …{ in: 段 }…)（回调参数要带括号、和 分段查 写在同一行），或 for (const 段 of 分片(ids))；确定数组很短的，在同一文件换掉一处旧写法抵上，并在 PR 里说明：\n${多.join("\n")}`).toEqual([]);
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
