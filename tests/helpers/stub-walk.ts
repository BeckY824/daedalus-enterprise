/**
 * 按一份界面用例实际走到的引用核桩（T-1798）：从用例里 esbuild 的入口出发逐文件走引用，桩正则接住的就停；
 * 走到没被接住的 "use server" 文件（全局会补空跑自动桩），而某个桩里手写的导出名在它身上也有，就是这个桩接错了地方。
 * 限度：靠名字重合判定，只有默认导出的组件桩搬了家认不出。
 */
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { 客户项目动作, 项目移交桩 } from "./action-stubs";

const 根 = path.resolve(__dirname, "../..");

type 桩项 = { re: RegExp; 位: string; 名: string[] };
export type 对不上 = { 位: string; 名: string[]; 写法: string[]; 文件: string };

const 解析 = (名: string, 源: string) => ts.createSourceFile(名, 源, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const 走 = (n: ts.Node, f: (n: ts.Node) => void) => {
  f(n);
  ts.forEachChild(n, (c) => 走(c, f));
};
const 字面 = (t: string) => {
  const k = t.lastIndexOf("/");
  return new RegExp(t.slice(1, k), t.slice(k + 1).replace("g", ""));
};
const 串 = (e: ts.Node): string | null =>
  ts.isStringLiteralLike(e)
    ? e.text
    : ts.isTemplateExpression(e)
      ? e.head.text + e.templateSpans.map((s) => "0" + s.literal.text).join("")
      : ts.isTaggedTemplateExpression(e)
        ? 串(e.template)
        : null;

/** 一段源码的运行时导出名（不含 default 和类型） */
function 导出(源: string): Set<string> {
  const 名 = new Set<string>();
  走(解析("s.tsx", 源), (n) => {
    const 带导出 = ts.canHaveModifiers(n) && ts.getModifiers(n)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    if (带导出 && ts.isVariableStatement(n)) for (const d of n.declarationList.declarations) if (ts.isIdentifier(d.name)) 名.add(d.name.text);
    if (带导出 && ts.isFunctionDeclaration(n) && n.name) 名.add(n.name.text);
    if (ts.isExportDeclaration(n) && !n.isTypeOnly && n.exportClause && ts.isNamedExports(n.exportClause)) {
      for (const x of n.exportClause.elements) if (!x.isTypeOnly) 名.add(x.name.text);
    }
  });
  名.delete("default");
  return 名;
}

/** 公用清单：变量名 → [正则, 自带的桩源码]；没有自带源码的用调用处给的 */
const 公用: Record<string, [RegExp, string?][]> = { 客户项目动作: [[客户项目动作]], 项目移交桩 };

/** 一份源码里的桩（正则 + 手写导出名）和打包入口 */
function 读(文件: string, 源: string) {
  const s = 解析(文件, 源);
  const 桩: 桩项[] = [];
  const 入口: string[] = [];
  const 引: string[] = [];
  const 行 = (n: ts.Node) => s.getLineAndCharacterOfPosition(n.getStart(s)).line + 1;
  const 声明 = new Map<string, ts.Expression>();
  走(s, (n) => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) 声明.set(n.name.text, n.initializer);
  });
  const 名集 = (e: ts.Node | string | undefined, 深 = 0): Set<string> => {
    if (typeof e === "string") return 导出(e);
    const r = new Set<string>();
    if (!e || 深 > 3) return r;
    走(e, (x) => {
      const t = 串(x);
      if (t && t.includes("export")) for (const v of 导出(t)) r.add(v);
      if (ts.isIdentifier(x)) {
        const d = 声明.get(x.text);
        if (d && d !== e) for (const v of 名集(d, 深 + 1)) r.add(v);
      }
    });
    return r;
  };
  /** 变量是某个 for-of 的循环变量时，返回那个 for-of */
  const 循环 = (n: ts.Node, 变量: string): ts.ForOfStatement | undefined => {
    for (let p = n.parent; p; p = p.parent) {
      if (ts.isForOfStatement(p) && new RegExp(`(^|[\\s\\[,])${变量}($|[\\s\\],])`).test(p.initializer.getText(s))) return p;
    }
    return undefined;
  };
  const 收 = (e: ts.Expression, 内容: ts.Node | string | undefined): void => {
    const 加 = (re: RegExp, c = 内容) => void 桩.push({ re, 位: `${path.relative(根, 文件)}:${行(e)}`, 名: [...名集(c)] });
    const 加公用 = (k: string) => 公用[k].forEach(([re, 自带]) => 加(re, 自带 ?? 内容));
    if (ts.isRegularExpressionLiteral(e)) return 加(字面(e.text));
    if (ts.isIdentifier(e)) {
      if (公用[e.text]) return 加公用(e.text);
      // 先认循环变量：别处常有同名的 const（const r = await …），先找声明会拿错
      const f = 循环(e, e.text);
      if (f) {
        const x = f.expression.getText(s);
        if (公用[x]) return 加公用(x);
        const a = ts.isIdentifier(f.expression) ? 声明.get(x) : f.expression;
        if (a && ts.isArrayLiteralExpression(a)) {
          for (const el of a.elements) {
            if (ts.isArrayLiteralExpression(el)) 收(el.elements[0], el.elements[1]);
            else 收(el, 内容);
          }
        }
        return;
      }
      const d = 声明.get(e.text);
      if (d) return 收(d, 内容);
      return;
    }
    if (ts.isNewExpression(e) && e.arguments?.length) {
      const t = e.arguments[0];
      if (ts.isStringLiteralLike(t)) return 加(new RegExp(t.text));
      if (ts.isTemplateExpression(t) && t.templateSpans.length === 1) {
        const f = 循环(e, t.templateSpans[0].expression.getText(s));
        if (f && ts.isArrayLiteralExpression(f.expression)) {
          for (const x of f.expression.elements) {
            const 对 = ts.isArrayLiteralExpression(x);
            const y = (对 ? x.elements[0] : x) as ts.StringLiteral;
            加(new RegExp(t.head.text + y.text + t.templateSpans[0].literal.text), 对 ? x.elements[1] : 内容);
          }
        }
      }
    }
  };
  走(s, (n) => {
    if (ts.isImportDeclaration(n)) 引.push((n.moduleSpecifier as ts.StringLiteral).text);
    if (ts.isCallExpression(n)) {
      const 调 = n.expression.getText(s);
      if ((调 === "stub" || 调 === "桩") && n.arguments[0]) 收(n.arguments[0], n.arguments[1]);
      if (调.endsWith(".onResolve")) {
        const o = n.arguments[0];
        const p = o && ts.isObjectLiteralExpression(o) ? o.properties.find((x) => x.name?.getText(s) === "filter") : undefined;
        if (p && ts.isPropertyAssignment(p)) {
          if (p.initializer.getText(s) !== "/.*/") 收(p.initializer, n.arguments[1]);
        } else if (p) {
          // for (const [filter, code] of 清单)
          const f = 循环(n, "filter");
          if (f) {
            const a = ts.isIdentifier(f.expression) ? 声明.get(f.expression.text) : f.expression;
            走(a ?? f.expression, (x) => {
              if (ts.isArrayLiteralExpression(x) && x.elements.length === 2 && ts.isRegularExpressionLiteral(x.elements[0])) 收(x.elements[0], x.elements[1]);
            });
          }
        }
      }
    }
    const t = 串(n);
    if (t && /createRoot|hydrateRoot|\.render\(/.test(t)) {
      for (const m of t.matchAll(/(?:from\s*|import\s*\(?\s*)["']((?:@\/|\.{1,2}\/|src\/|\/)[^"'\n]+|0[^"'\n]*)["']/g)) 入口.push(m[1]);
    }
    if (ts.isStringLiteralLike(n) && /^(\.\/)?src\/.+\.tsx?$/.test(n.text) && /entryPoints|path\.(resolve|join)/.test(n.parent.getText(s).slice(0, 80) + n.parent.parent.getText(s).slice(0, 80))) {
      入口.push("./" + n.text.replace(/^\.\//, ""));
    }
  });
  if (!入口.length && 桩.length) {
    走(s, (n) => {
      const t = 串(n);
      if (t) for (const m of t.matchAll(/from\s*["'](@\/[^"'\n]+)["']/g)) 入口.push(m[1]);
    });
  }
  return { 桩, 入口, 引 };
}

const 服务端缓 = new Map<string, Set<string> | null>();
/** "use server" 文件返回它的导出名，别的返回 null */
const 服务端导出 = (f: string) => {
  let r = 服务端缓.get(f);
  if (r === undefined) {
    const 源 = fs.readFileSync(f, "utf8");
    r = /^(?:\s|\/\*[\s\S]*?\*\/|\/\/[^\n]*\n)*["']use server["']/.test(源.slice(0, 600)) ? 导出(源) : null;
    服务端缓.set(f, r);
  }
  return r;
};
const 引缓 = new Map<string, string[]>();
/** 打包后还剩的引用（先转译，去掉纯类型引用） */
const 引们 = (f: string) => {
  let r = 引缓.get(f);
  if (!r) {
    let c = /\.[jt]sx?$/.test(f) ? fs.readFileSync(f, "utf8") : "";
    if (/\.tsx?$/.test(f)) {
      c = ts.transpileModule(c, { fileName: f, compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.Preserve } }).outputText;
    }
    r = c ? ts.preProcessFile(c, true, true).importedFiles.map((i) => i.fileName) : [];
    引缓.set(f, r);
  }
  return r;
};
const 解 = (i: string, 从: string) => {
  if (!/^(@\/|\.{1,2}(\/|$)|\/|src\/)/.test(i)) return undefined;
  const p = i.startsWith("@/") ? `${根}/src/${i.slice(2)}` : path.resolve(从, i);
  return ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".json", "/index.ts", "/index.tsx", "/index.js"]
    .map((e) => p + e)
    .find((x) => fs.statSync(x, { throwIfNoEntry: false })?.isFile());
};

/** 核一份用例。不打包或没有桩返回 null */
export function 核用例(文件: string, 源 = fs.readFileSync(文件, "utf8")): { 对不上: 对不上[] } | null {
  if (!/esbuild|helpers\/project-detail-page/.test(源)) return null;
  const r = 读(文件, 源);
  // action-stubs 是工具函数，不是某份用例的桩
  for (const i of r.引.filter((x) => x.startsWith("./helpers/") && !x.endsWith("action-stubs"))) {
    const f = path.resolve(path.dirname(文件), `${i}.ts`);
    if (!fs.existsSync(f)) continue;
    const h = 读(f, fs.readFileSync(f, "utf8"));
    r.桩.push(...h.桩);
    r.入口.push(...h.入口);
  }
  if (!r.桩.length || !r.入口.length) return null;
  const 漏 = new Map<string, Set<string>>();
  const 看过 = new Set<string>();
  const 队: [string, string][] = [...new Set(r.入口)].filter((x) => !x.startsWith("0")).map((x) => [x.startsWith("src/") ? `./${x}` : x, 根]);
  while (队.length) {
    const [i, 从] = 队.pop()!;
    if (r.桩.some((x) => x.re.test(i))) continue;
    const q = 解(i, 从);
    if (!q) continue;
    if (服务端导出(q)) {
      漏.set(q, (漏.get(q) ?? new Set()).add(i));
      continue;
    }
    if (看过.has(q)) continue;
    看过.add(q);
    for (const j of 引们(q)) 队.push([j, path.dirname(q)]);
  }
  const 出: 对不上[] = [];
  for (const x of r.桩) {
    for (const [f, 写法] of 漏) {
      const 名 = x.名.filter((n) => 服务端导出(f)!.has(n));
      if (名.length) 出.push({ 位: x.位, 名, 写法: [...写法], 文件: path.relative(根, f) });
    }
  }
  return { 对不上: 出 };
}
