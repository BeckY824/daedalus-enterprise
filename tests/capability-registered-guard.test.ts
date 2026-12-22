/**
 * T-0818 守卫：代码里判断的能力键都要登记进能力表（capability-data.ts）。
 * 为什么：没登记的键，签发脚本不认、签不进授权文件，普通授权（不是 *）的客户开关打开也不生效（T-0810、T-0818 撞过两轮，共十个键）。
 * 扫法：语法树，不靠正则。src/ 下 能力 / 新功能开着 / 授权允许 / 能力有效 / 读能力开关 的每个调用（认改名导入），
 * 第一个参数解成键：字面量、能力表.<名>、指向它们的常量。解不出的必须列进「动态参数」并写理由。
 * 确实不该登记的列进「不登记」并写理由；两张清单里没人用了的也要红，逼着删。
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { 二阶段前已有, 全部key, 现状放行新增, 能力表 } from "@/lib/capability-data";
import { 需能力键们 } from "@/lib/enterprise/settings-registry";

const 不登记: Readonly<Record<string, string>> = {
  "policy-table": "内部调试用：新旧两套权限判定的切换，结果逐格对拍一致，不是卖给客户的功能；按授权模式恒关 = 走旧判定",
  "ai-rate-limit": "AI 限流落库，运维用；授权文件有效才走，直读开关值、不看启用清单（ai-quota-db.ts）",
  "home-paste-confirm-first": "跟着粘贴直写走，直读开关值、不过授权",
  "home-paste-autofill": "同上，没设 = 开",
  "home-paste-autoadvance": "同上，没设 = 开",
};
const 动态参数: Readonly<Record<string, string>> = {
  "src/app/(app)/settings/scene-pack-actions.ts:k": "先查过在能力表里",
  "src/app/(app)/settings/scene-pack-state.ts:k": "遍历场景包的能力键，类型就是能力表的键",
  "src/app/(app)/settings/switch-overview-actions.ts:k": "遍历能力表",
  "src/lib/enterprise/paid-assign.ts:key": "形参类型就是能力表的键，调用处传的是 能力表.<名>",
  "src/lib/enterprise/settings-effective-caps.ts:键": "只问设置注册表的「需能力」键，下面单独核它们都登记了",
  "src/lib/enterprise/switch-license.ts:x.键": "先查过在能力表里",
};
/** 判断函数自己的实现 */
const 实现 = new Set(["src/lib/capability.ts", "src/lib/capability-store.ts", "src/lib/new-feature-gate.ts"]);
const 判断们 = new Set(["能力", "新功能开着", "授权允许", "能力有效", "读能力开关"]);
const 来源模块 = /(?:^|\/)(?:capability|capability-store|new-feature-gate)$/;

type 源 = Record<string, string>;
type 命中 = { 处: string; 文件: string; 参: string; 键: string | null };

const 剥 = (e: ts.Expression): ts.Expression =>
  ts.isAsExpression(e) || ts.isSatisfiesExpression(e) || ts.isParenthesizedExpression(e) || ts.isNonNullExpression(e) ? 剥(e.expression) : e;

function 扫(源们: 源): 命中[] {
  const 树们 = Object.entries(源们).map(([f, 文]) => ({ f, 树: ts.createSourceFile(f, 文, ts.ScriptTarget.Latest, true, f.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS) }));
  const 顶层 = new Map<string, Map<string, ts.Expression>>(); // 文件 → 顶层常量
  const 导入 = new Map<string, Map<string, string>>(); // 文件 → 本地名 → 原名
  for (const { f, 树 } of 树们) {
    const m = new Map<string, ts.Expression>();
    for (const s of 树.statements) if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) if (ts.isIdentifier(d.name) && d.initializer) m.set(d.name.text, d.initializer);
    顶层.set(f, m);
    const 入 = new Map<string, string>();
    for (const s of 树.statements) {
      const b = ts.isImportDeclaration(s) ? s.importClause?.namedBindings : undefined;
      if (b && ts.isNamedImports(b)) for (const x of b.elements) 入.set(x.name.text, (x.propertyName ?? x.name).text);
    }
    导入.set(f, 入);
  }
  const 解 = (e0: ts.Expression, f: string, 层 = 0): string | null => {
    const e = 剥(e0);
    if (ts.isStringLiteralLike(e)) return e.text;
    if (ts.isPropertyAccessExpression(e) && e.expression.getText() === "能力表") return (能力表 as Record<string, string>)[e.name.text] ?? null;
    if (!ts.isIdentifier(e) || 层 > 5) return null;
    // 函数形参盖住同名的顶层常量：值看调用方，解不出
    for (let p: ts.Node | undefined = e.parent; p; p = p.parent) if (ts.isFunctionLike(p) && p.parameters.some((x) => x.name.getText() === e.text)) return null;
    const 本 = 顶层.get(f)?.get(e.text);
    if (本) return 解(本, f, 层 + 1);
    // 导入进来的：找别的文件里那个名字的顶层常量，值要唯一，否则当解不出
    const 原名 = 导入.get(f)?.get(e.text);
    if (!原名) return null;
    const 值 = new Set<string | null>();
    for (const [g, m] of 顶层) { const x = m.get(原名); if (x) 值.add(解(x, g, 层 + 1)); }
    return 值.size === 1 ? [...值][0] : null;
  };
  const 出: 命中[] = [];
  for (const { f, 树 } of 树们) {
    if (实现.has(f)) continue;
    const 本地名 = new Set<string>();
    for (const s of 树.statements) {
      if (!ts.isImportDeclaration(s) || !来源模块.test((s.moduleSpecifier as ts.StringLiteral).text)) continue;
      const b = s.importClause?.namedBindings;
      if (b && ts.isNamedImports(b)) for (const x of b.elements) if (判断们.has((x.propertyName ?? x.name).text)) 本地名.add(x.name.text);
    }
    if (!本地名.size) continue;
    const 走 = (n: ts.Node): void => {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && 本地名.has(n.expression.text) && n.arguments[0]) {
        const 参 = 剥(n.arguments[0]);
        出.push({ 处: `${f}:${树.getLineAndCharacterOfPosition(n.getStart()).line + 1}`, 文件: f, 参: 参.getText(), 键: 解(参, f) });
      }
      ts.forEachChild(n, 走);
    };
    走(树);
  }
  return 出;
}

const 登记 = new Set<string>(Object.values(能力表));
const 没登记 = (们: 命中[]) => 们.filter((h) => h.键 !== null && !登记.has(h.键) && !Object.hasOwn(不登记, h.键)).map((h) => `${h.处} 判断了「${h.键}」，没登记进能力表`);
const 解不出 = (们: 命中[]) => 们.filter((h) => h.键 === null && !Object.hasOwn(动态参数, `${h.文件}:${h.参}`)).map((h) => `${h.处} 的键「${h.参}」认不出来`);

function 读源码(): 源 {
  const 出: 源 = {};
  const 走 = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.posix.join(d, e.name);
      if (e.isDirectory()) { if (e.name !== "generated") 走(p); }
      else if (/\.tsx?$/.test(e.name)) {
        const 文 = fs.readFileSync(p, "utf8");
        // 只解析会用到的：判断的调用方，和直接写着键样字符串 / 能力表 的常量定义处
        if (/capability|new-feature-gate|=\s*"[a-z0-9]+(?:-[a-z0-9]+)*"/.test(文)) 出[p] = 文;
      }
    }
  };
  走("src");
  return 出;
}

describe("判断的能力键都登记了", () => {
  const 们 = 扫(读源码());
  it("扫得到东西（防止守卫形同虚设）", () => {
    expect(们.length).toBeGreaterThan(80);
    for (const k of ["guide-agent", "cold-21-43", "invoice-by-amount", "policy-table", "auto-assign"]) expect(们.map((h) => h.键), k).toContain(k);
  });
  it("没有没登记的键；不该登记的要在「不登记」里写理由", () => expect(没登记(们)).toEqual([]));
  it("键认不出来的调用都在「动态参数」里写了理由", () => expect(解不出(们)).toEqual([]));
  it("设置注册表「需能力」的键都登记了", () => expect(需能力键们.filter((k) => !登记.has(k))).toEqual([]));
  // 用常量写的键旧守卫认不出：登记了却漏放行，没有授权文件的客户写 true 也打不开
  it("代码里判断的新增键都在「现状放行新增」里", () => {
    const 放行 = new Set<string>([...二阶段前已有, ...现状放行新增]);
    const 判断的 = new Set(们.map((h) => h.键));
    expect(全部key.filter((k) => 判断的.has(k) && !放行.has(k))).toEqual([]);
  });
  it("两张清单没有过期条目，「不登记」的确实没登记", () => {
    const 键们 = new Set(们.map((h) => h.键)), 动 = new Set(们.filter((h) => h.键 === null).map((h) => `${h.文件}:${h.参}`));
    expect(Object.keys(不登记).filter((k) => !键们.has(k) || 登记.has(k))).toEqual([]);
    expect(Object.keys(动态参数).filter((k) => !动.has(k))).toEqual([]);
  });
});

describe("守卫自己认得出坏写法", () => {
  const 头 = 'import { 新功能开着 } from "@/lib/capability";\n';
  it.each([
    ["字面量", { "src/a.ts": `${头}export const a = () => 新功能开着("zz-new");` }],
    ["跨行、带断言", { "src/a.ts": `${头}export const a = () => 新功能开着(\n  "zz-new" as never,\n);` }],
    ["别的文件的常量", { "src/k.ts": 'export const 新键 = "zz-new";', "src/a.ts": `import { 新键 } from "./k";\n${头}export const a = () => 新功能开着(新键);` }],
    ["改名导入", { "src/a.ts": 'import { 能力 as 能 } from "../lib/capability";\nexport const a = () => 能("zz-new");' }],
    ["轻量入口", { "src/a.ts": 'import { 新功能开着 } from "@/lib/new-feature-gate";\nexport const a = () => 新功能开着("zz-new");' }],
    ["直读开关值", { "src/a.ts": 'import { 读能力开关 } from "@/lib/capability-store";\nexport const a = () => 读能力开关("zz-new");' }],
  ] as [string, 源][])("%s：没登记就红", (_, 源们) => expect(没登记(扫(源们))).toHaveLength(1));
  it("形参和别处的常量同名：不当成那个常量，按认不出来算", () => {
    const 们 = 扫({ "src/k.ts": 'export const k = "prebrief";', "src/a.ts": `${头}export const a = (k: string) => 新功能开着(k);` });
    expect(解不出(们)).toHaveLength(1);
  });
  it("键是变量、认不出来：红", () => expect(解不出(扫({ "src/a.ts": `${头}export const a = (k: string) => 新功能开着(k);` }))).toHaveLength(1));
  it("登记过的、注释里的不红", () => {
    const 们 = 扫({ "src/a.ts": `${头}// 新功能开着("zz-new")\nexport const a = () => 新功能开着("prebrief");` });
    expect([...没登记(们), ...解不出(们)]).toEqual([]);
  });
});
