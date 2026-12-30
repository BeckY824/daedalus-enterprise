/**
 * T-0794 守卫：手机卡 的卡格写列 key 时，那一列得画得出东西，不然手机上整格是「—」。
 *   1. 写的 key 在同一个文件的列里找得到
 *   2. 那一列有 render；没有 render 的手机上直接显示原值，要有 dataIndex，并登记在 直接显示原值（人看过：不是内部 id、枚举值，要打码的服务端已打码）
 * 只认写死的 key（含 三元、&& 两边的）；卡格写成函数的自己负责，别的写法判不准就红，改成写死的 key 或函数。
 * 列按同一文件里带 title 的对象认；同 key 的列有几份（按条件二选一）时每份都要过。
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

/** 「文件:列 key」→ 为什么原值能直接给人看 */
const 直接显示原值: Record<string, string> = {
  "src/app/(app)/projects/cold/ColdListView.tsx:项目": "项目名，电脑表格同样显示原值；行由 读冷项目列表 按可见范围读出",
  "src/packs/finance/ui/invoicing/InvoiceAskList.tsx:客户": "客户显名，只给财务看，电脑表格同样显示原值",
  "src/packs/finance/ui/invoicing/InvoiceAskList.tsx:title": "开票抬头，只给财务看，电脑表格同样显示原值",
};

const 根 = path.resolve(__dirname, "..");
const 卡格位 = new Set(["名", "节点", "负责人", "跟进", "操作", "格"]);

function 查(文件: string, 源码: string) {
  const sf = ts.createSourceFile(文件, 源码, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const 名 = (p: ts.ObjectLiteralElementLike) => (p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) ? p.name.text : "");
  const 列: { key: string; 有画: boolean; 有取值: boolean }[] = [];
  const 用: string[] = []; const 判不准: string[] = [];
  let 卡数 = 0;
  let 全列 = false; // 全列手机卡(…)：表格每一列都上卡片，那就每一列都要查

  const 收格 = (e: ts.Expression): void => {
    if (ts.isParenthesizedExpression(e) || ts.isAsExpression(e)) return 收格(e.expression);
    if (ts.isStringLiteralLike(e)) { 用.push(e.text); return; }
    if (ts.isConditionalExpression(e)) { 收格(e.whenTrue); 收格(e.whenFalse); return; }
    if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) return 收格(e.right);
    if (ts.isArrowFunction(e) || ts.isFunctionExpression(e) || (ts.isIdentifier(e) && e.text === "undefined")) return;
    判不准.push(e.getText(sf));
  };
  let 本卡全列 = false;
  const 收卡 = (n: ts.Node): void => {
    if (ts.isArrowFunction(n) || ts.isFunctionExpression(n)) return;
    if (ts.isSpreadAssignment(n) || ts.isShorthandPropertyAssignment(n)) { 判不准.push(n.getText(sf)); return; }
    if (ts.isPropertyAssignment(n) && 卡格位.has(名(n))) return 收格(n.initializer);
    if (ts.isCallExpression(n) && n.expression.getText(sf) === "全列手机卡") { 全列 = true; 本卡全列 = true; }
    ts.forEachChild(n, 收卡);
  };
  const 走 = (n: ts.Node): void => {
    if (ts.isJsxAttribute(n) && n.name.getText(sf) === "手机卡") {
      卡数++; 本卡全列 = false;
      const 前 = 用.length + 判不准.length;
      if (n.initializer) 收卡(n.initializer);
      if (!本卡全列 && 用.length + 判不准.length === 前) 判不准.push(n.getText(sf).slice(0, 80));
    }
    if (ts.isObjectLiteralExpression(n)) {
      const 项 = new Map(n.properties.map((p) => [名(p), p]));
      const 字 = (k: string) => { const p = 项.get(k); return p && ts.isPropertyAssignment(p) && ts.isStringLiteralLike(p.initializer) ? p.initializer.text : undefined; };
      const key = 字("key") ?? 字("dataIndex");
      if (项.has("title") && key !== undefined) 列.push({ key, 有画: 项.has("render"), 有取值: 项.has("dataIndex") });
    }
    ts.forEachChild(n, 走);
  };
  走(sf);
  // 单独放一个文件的列（./xxx-column）：打开那份一起收，它照样要有 render
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier) || !/^\.\/[\w-]+-column$/.test(st.moduleSpecifier.text)) continue;
    const 路 = path.join(根, path.dirname(文件), `${st.moduleSpecifier.text}.tsx`);
    走(ts.createSourceFile(路, fs.readFileSync(路, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
  }
  if (全列) 用.push(...列.map((c) => c.key));

  const 错 = 判不准.map((t) => `${文件}：卡格判不准「${t}」`);
  const 原值列 = new Set<string>();
  for (const k of new Set(用)) {
    const 们 = 列.filter((c) => c.key === k);
    if (!们.length) 错.push(`${文件}:${k} 找不到这一列`);
    for (const c of 们) {
      if (c.有画) continue;
      if (!c.有取值) 错.push(`${文件}:${k} 没有 render 也没有 dataIndex，手机上是「—」`);
      else 原值列.add(`${文件}:${k}`);
    }
  }
  return { 卡数, 错, 原值列: [...原值列] };
}

function 页面们(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    return d.isDirectory() ? (d.name === "generated" ? [] : 页面们(p)) : d.name.endsWith(".tsx") ? [p] : [];
  });
}

describe("手机卡 的卡格写列 key，那一列得画得出东西（T-0794）", () => {
  it("全站：key 找得到列；没 render 的列都登记过", () => {
    const 果 = 页面们(path.join(根, "src")).map((p) => ({ p, s: fs.readFileSync(p, "utf8") }))
      .filter((x) => /手机卡=/.test(x.s)).map((x) => 查(path.relative(根, x.p), x.s));
    expect(果.reduce((n, x) => n + x.卡数, 0), "一个 手机卡 都没扫到，守卫失效了").toBeGreaterThan(0);
    expect(果.flatMap((x) => x.错)).toEqual([]);
    expect(果.flatMap((x) => x.原值列).sort(), "没写 render 的列手机上直接显示原值：看过能给人看再登记，不能就补 render").toEqual(Object.keys(直接显示原值).sort());
  });

  it("守卫自己认得出坏写法", () => {
    const 页 = (列: string, 卡: string) => `const 列=[${列}];const V=()=><DataList 列={列} 手机卡={${卡}}/>;`;
    expect(查("a.tsx", 页(`{title:"甲",key:"甲",render:()=>1}`, `{名:"甲",跟进:(r)=>r.x}`))).toEqual({ 卡数: 1, 错: [], 原值列: [] });
    expect(查("a.tsx", 页(`{title:"甲",key:"甲",dataIndex:"甲"}`, `{名:"甲"}`)).原值列).toEqual(["a.tsx:甲"]);
    expect(查("a.tsx", 页(`{title:"甲",key:"甲"}`, `开?{名:"甲"}:undefined`)).错).toHaveLength(1);
    expect(查("a.tsx", 页(`{title:"甲",dataIndex:"甲",render:()=>1}`, `{名:"甲",附:[{标:"乙",格:开?"乙":"甲"}]}`)).错).toEqual(["a.tsx:乙 找不到这一列"]);
    expect(查("a.tsx", 页("", "{名:某键}")).错).toHaveLength(1);
    expect(查("a.tsx", 页("", "外面的卡")).错).toHaveLength(1);
    expect(查("a.tsx", 页(`{title:"甲",key:"甲",render:()=>1},{title:"乙",key:"乙",dataIndex:"乙"}`, `全列手机卡(列,{名:(r)=>r.x})`))).toEqual({ 卡数: 1, 错: [], 原值列: ["a.tsx:乙"] });
    expect(查("a.tsx", 页(`{title:"甲",key:"甲"}`, `全列手机卡(列,{名:(r)=>r.x})`)).错).toHaveLength(1);
  });
});
