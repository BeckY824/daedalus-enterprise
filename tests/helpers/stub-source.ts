/**
 * 求出界面用例里一条 esbuild 桩的导出名（T-1900，给 stub-walk 核「少导出」用）。
 * 把桩内容表达式连同它用到的同文件 const / function 拼成一小段，在空沙箱里算出源码字符串（只给 helpers/action-stubs 那几样）。
 * 返回 null = 看不透，什么名都可能有，调用方不报。
 */
import vm from "node:vm";
import ts from "typescript";
import * as 动作桩 from "./action-stubs";

/** 从引用处往外找同名的 const / let / function 声明 */
function 找声明(n: ts.Identifier): ts.VariableDeclaration | ts.FunctionDeclaration | undefined {
  for (let p: ts.Node = n.parent; p; p = p.parent) {
    if (!ts.isBlock(p) && !ts.isSourceFile(p)) continue;
    for (const st of p.statements) {
      if (ts.isFunctionDeclaration(st) && st.name?.text === n.text) return st;
      if (!ts.isVariableStatement(st)) continue;
      const d = st.declarationList.declarations.find((x) => ts.isIdentifier(x.name) && x.name.text === n.text);
      if (d) return d;
    }
  }
  return undefined;
}

function 算(s: ts.SourceFile, e: ts.Expression): string | null {
  const 用到 = new Set<ts.VariableDeclaration | ts.FunctionDeclaration>();
  const 收 = (n: ts.Node) => {
    if (ts.isIdentifier(n) && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n)) {
      const d = 找声明(n);
      if (d && !用到.has(d)) {
        用到.add(d);
        收(ts.isFunctionDeclaration(d) ? d : (d.initializer ?? d.name));
      }
    }
    ts.forEachChild(n, 收);
  };
  收(e);
  const 前 = [...用到]
    .sort((a, b) => a.pos - b.pos)
    .map((d) => (ts.isFunctionDeclaration(d) ? d.getText(s) : `var ${d.name.getText(s)} = ${d.initializer?.getText(s) ?? "undefined"};`));
  const 码 = ts.transpileModule(`${前.join("\n")}\n__出 = (${e.getText(s)});`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const 场: Record<string, unknown> = { ...动作桩 };
  try {
    vm.runInNewContext(码, 场, { timeout: 1000 });
  } catch {
    return null;
  }
  return typeof 场.__出 === "string" ? 场.__出 : null;
}

/** 一段桩源码的导出名（含 default）；CommonJS、export *、没有任何 export 都算看不透 */
function 读导出(码: string): Set<string> | null {
  if (/\bmodule\.exports\b|(^|[;\n{}])\s*exports[.[]/.test(码)) return null;
  const 名 = new Set<string>();
  let 有 = false;
  for (const n of ts.createSourceFile("s.tsx", 码, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX).statements) {
    const 修 = ts.canHaveModifiers(n) ? (ts.getModifiers(n) ?? []) : [];
    if (ts.isExportAssignment(n)) 名.add("default");
    else if (ts.isExportDeclaration(n)) {
      if (!n.exportClause) return null;
      if (ts.isNamedExports(n.exportClause)) for (const x of n.exportClause.elements) 名.add(x.name.text);
      else 名.add(n.exportClause.name.text);
    } else if (修.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) {
      if (修.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)) 名.add("default");
      else if (ts.isVariableStatement(n)) for (const d of n.declarationList.declarations) 名.add(d.name.getText());
      else if (ts.isFunctionDeclaration(n) || ts.isClassDeclaration(n)) 名.add(n.name!.text);
    } else continue;
    有 = true;
  }
  return 有 ? 名 : null;
}

/** contents 写成 a.pluginData 时，取 onResolve 回调里唯一的那个 pluginData；只认直接写的字面量和 补全动作桩(…)，别的仍看不透 */
function 换插件数据(s: ts.SourceFile, e: ts.Expression, 解回调: ts.Node): ts.Expression {
  let x = e;
  while (ts.isAsExpression(x) || ts.isNonNullExpression(x) || ts.isParenthesizedExpression(x)) x = x.expression;
  if (!ts.isPropertyAccessExpression(x) || x.name.text !== "pluginData") return e;
  const 值: ts.Expression[] = [];
  let 别的写法 = false;
  const 找 = (n: ts.Node) => {
    if (ts.isPropertyAssignment(n) && n.name.getText(s) === "pluginData") 值.push(n.initializer);
    if (ts.isShorthandPropertyAssignment(n) && n.name.text === "pluginData") 别的写法 = true;
    ts.forEachChild(n, 找);
  };
  找(解回调);
  const v = 值.length === 1 && !别的写法 ? 值[0] : undefined;
  const 认得 = v && (ts.isStringLiteralLike(v) || ts.isTemplateExpression(v) || (ts.isCallExpression(v) && v.expression.getText(s) === "补全动作桩"));
  return 认得 ? v : e;
}

/** 内容 = stub 的第二个实参；或 onResolve 回调加 onLoad 回调（那就认里面唯一的 contents） */
export function 桩导出(s: ts.SourceFile, 内容: ts.Node | ts.Node[] | undefined): Set<string> | null {
  let e = 内容 as ts.Expression | undefined;
  if (Array.isArray(内容)) {
    const 出: ts.Expression[] = [];
    const 找 = (n: ts.Node) => {
      if (ts.isPropertyAssignment(n) && n.name.getText(s) === "contents") 出.push(n.initializer);
      if (ts.isShorthandPropertyAssignment(n) && n.name.text === "contents") 出.push(n.name);
      ts.forEachChild(n, 找);
    };
    内容.forEach(找);
    e = 出.length === 1 ? 换插件数据(s, 出[0], 内容[0]) : undefined;
  }
  const 码 = e ? 算(s, e) : null;
  return 码 === null ? null : 读导出(码);
}
