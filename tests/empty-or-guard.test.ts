/**
 * T-1062：Prisma 会丢掉套在 AND 里的空「或」，条件变成不限。静态守卫：`OR:` 的值是变量、展开、算出来的，且同一个函数里没对名单判空的写法，按文件登记、只减不增。
 * 改法：`x.length ? { OR: x… } : { id: { in: [] } }`
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import 基线 from "./empty-or-baseline.json";
import { 人员收窄where } from "@/lib/agent/coach-people";
import { defaultClient } from "@/lib/prisma";
import { resetDb } from "./reset";

const 源 = path.join(__dirname, "..", "src");

/** 这个表达式靠哪个名单撑着：x、x.map(…)、[...x]、[...x.map(…)] → x；说不清的给 null */
function 名单(e: ts.Expression): string | null {
  if (ts.isIdentifier(e)) return e.text;
  if (ts.isCallExpression(e) && ts.isPropertyAccessExpression(e.expression) && /^(map|flatMap)$/.test(e.expression.name.text)) return e.expression.expression.getText();
  if (ts.isArrayLiteralExpression(e) && e.elements.length === 1 && ts.isSpreadElement(e.elements[0])) return 名单(e.elements[0].expression);
  return null;
}

/** 写死的数组里有一个不是展开的元素 = 不会空 */
const 不会空 = (e: ts.Expression) => ts.isArrayLiteralExpression(e) && e.elements.some((x) => !ts.isSpreadElement(x));

function 判过空(节: ts.Node, 名: string): boolean {
  let f: ts.Node = 节;
  while (f.parent && !ts.isFunctionLike(f)) f = f.parent;
  const n = 名.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}_$.])(!${n}\\.length(?!\\s*[=<>])|${n}\\.length\\s*(\\?|&&|\\)|>\\s*0|===?\\s*0|!==?\\s*0))`, "u").test(f.getText());
}

export function 数(文本: string): number {
  let n = 0;
  const 走 = (节: ts.Node) => {
    const 值 = ts.isPropertyAssignment(节) && 节.name.getText() === "OR" ? 节.initializer
      : ts.isShorthandPropertyAssignment(节) && 节.name.text === "OR" ? 节.name : null;
    if (值 && !不会空(值)) {
      const 名 = 名单(值);
      if (!名 || !判过空(节, 名)) n++;
    }
    ts.forEachChild(节, 走);
  };
  走(ts.createSourceFile("x.tsx", 文本, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
  return n;
}

function 所有ts(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) return d.name === "generated" ? [] : 所有ts(p);
    return /\.tsx?$/.test(d.name) && !d.name.endsWith(".d.ts") ? [p] : [];
  });
}

describe("空「或」守卫（T-1062）", () => {
  const 现在 = new Map<string, number>();
  for (const f of 所有ts(源)) {
    const n = 数(fs.readFileSync(f, "utf8"));
    if (n) 现在.set(path.relative(源, f).replaceAll("\\", "/"), n);
  }
  const 记 = 基线 as Record<string, number>;

  it("检测器自测", () => {
    expect(数("const w = { OR: [a, ...b] };")).toBe(0);
    expect(数("const w = { OR: [...b] };")).toBe(1);
    expect(数("const w = { OR: xs.map(f) };")).toBe(1);
    expect(数("const f = () => ({ OR });")).toBe(1);
    expect(数("const f = () => (xs.length === 1 ? xs[0] : { OR: xs });")).toBe(1);
    expect(数("const f = () => (xs.length ? { OR: xs.map(g) } : { id: { in: [] } });")).toBe(0);
    expect(数("function f() { if (!xs.length) return null; return { OR: [...xs] }; }")).toBe(0);
  });

  it("登记表只减不增、文件名排序", () => {
    const 多 = [...现在].filter(([f, n]) => n > (记[f] ?? 0)).map(([f, n]) => `${f}: ${n}（登记 ${记[f] ?? 0}）`);
    expect(多, "新写的 OR 用了变量 / 展开又没判空：名单空时给 { id: { in: [] } }").toEqual([]);
    expect(Object.entries(记).filter(([f, n]) => (现在.get(f) ?? 0) < n).map(([f, n]) => `${f}: ${n} → ${现在.get(f) ?? 0}`), "少了就把 empty-or-baseline.json 改小").toEqual([]);
    expect(Object.keys(记)).toEqual(Object.keys(记).sort());
  });

  it("名单空时人员收窄一个都不给，不是一个空「或」", () => {
    expect(人员收窄where("同事", [])).toEqual({ id: { in: [] } });
    expect(人员收窄where("组织成员", [])).toEqual({ userId: { in: [] } });
  });
});

describe("空「或」行为（T-1062）", () => {
  it("名单空时收窄套进 AND 查同事：一个都查不到，不是全给", async () => {
    await resetDb();
    await defaultClient.user.create({ data: { email: "e@t", name: "测试员", password: "x" } });
    expect(await defaultClient.user.findMany({ where: { AND: [人员收窄where("同事", []) as object] } })).toEqual([]);
  });
});
