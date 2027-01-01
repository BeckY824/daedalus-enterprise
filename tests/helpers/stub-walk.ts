/**
 * 按一份界面用例实际走到的引用核桩（T-1798）：从用例里 esbuild 的入口出发逐文件走引用，桩正则接住的就停；
 * 走到没被接住的 "use server" 文件（全局会补空跑自动桩），而某个桩里手写的导出名在它身上也有，就是这个桩接错了地方。
 * 限度：靠名字重合判定，只有默认导出的组件桩搬了家认不出；桩写在 helpers 里只认用例直接引的那一层；
 * 按来路分的桩（回调里看 importer）当成一律接住；onLoad 只认同一插件里 namespace 写成字符串字面量的。
 *
 * 另核「少导出」（T-1900）：走到的引用被某条桩接住，静态 import / export from 写的名字（含 default，不含类型、import *、动态 import）
 * 桩里没有，打包就失败。多条都接得住时按书写次序认第一条（同 esbuild 的 onResolve 次序）。
 * 桩内容用 stub-source.ts 求出源码再读导出名；下面几种认作「什么名都可能有」，不报：
 * 求不出来（用到页面对象、回调参数、别的模块）、写了 module.exports / exports.x（含 Proxy）、export * 、
 * 一句 export 也没有（esbuild 当 CommonJS，缺名只警告）。没被用例桩接住的 "use server" 文件由
 * tests/setup-ui-server-actions.ts 按源码自动补全，本来就不会缺。
 * 分不清哪个包用哪套桩时（写了两个以上插件 setup(…)，含 helpers 里的；或引了别的带 esbuild 的公用文件 *-kit 之类），
 * 每套插件都有桩接得住这条引用（不在任何 setup 里的桩算各套都有）、且接得住的几条全都缺这个名才报；其中有一条看不透就不报。
 * 有一套接不住就不报：那套打出来的包走的是真文件。
 * 入口代码自己（stdin / entryPoints 字符串里）import 的名字不核，只核走到的 src 文件要的名字。
 * 整份跳过（有桩却取不出入口）的份数和看不透的条数，守卫里设了只减不增的上限。
 */
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { 客户项目动作, 项目移交桩, 文件导出名 } from "./action-stubs";
import { 桩导出 } from "./stub-source";

const 根 = path.resolve(__dirname, "../..");

type 桩项 = { re: RegExp; 位: string; 组: string | null; 名: string[]; 全: () => Set<string> | null };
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

/** 插件的 setup 方法 / 属性。按语法树认，注释和字符串里的「setup(」不算 */
const 是装配 = (n: ts.Node) => (ts.isMethodDeclaration(n) || ts.isPropertyAssignment(n)) && n.name.getText() === "setup";
/** 这个节点属于哪套插件；不在任何 setup 里返回 null */
const 组号 = (文件: string, n: ts.Node) => {
  for (let p = n.parent; p; p = p.parent) if (是装配(p)) return `${文件}@${p.pos}`;
  return null;
};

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
  const 名集 = (e: ts.Node | ts.Node[] | string | undefined, 深 = 0): Set<string> => {
    if (typeof e === "string") return 导出(e);
    if (Array.isArray(e)) return new Set(e.flatMap((x) => [...名集(x, 深)]));
    const r = new Set<string>();
    if (!e || 深 > 3) return r;
    走(e, (x) => {
      // 模板开头是变量紧接 export（`${rec}export const …`）时，占位 0 和 export 要隔开
      const t = 串(x)?.replace(/0(?=export\b)/g, "0;");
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
  /** 一个节点里所有字符串常量（插件的 namespace 名） */
  const 串们 = (n: ts.Node) => {
    const r = new Set<string>();
    走(n, (x) => void (ts.isStringLiteralLike(x) && r.add(x.text)));
    return r;
  };
  /** onResolve 把引用改到某个 namespace 时，返回值写在同一插件 onLoad({ namespace }) 的 contents 里 */
  const 装载 = (解: ts.CallExpression): ts.Node[] => {
    const 回调 = 解.arguments[1];
    if (!回调) return [];
    const 空间 = 串们(回调);
    let 插件: ts.Node = 解;
    while (插件.parent && !ts.isFunctionLike(插件)) 插件 = 插件.parent;
    const r: ts.Node[] = [];
    走(插件, (x) => {
      if (!ts.isCallExpression(x) || !x.expression.getText(s).endsWith(".onLoad") || !x.arguments[1]) return;
      const o = x.arguments[0];
      const p = ts.isObjectLiteralExpression(o) ? o.properties.find((y) => y.name?.getText(s) === "namespace") : undefined;
      if (p && ts.isPropertyAssignment(p) && ts.isStringLiteralLike(p.initializer) && 空间.has(p.initializer.text)) r.push(x.arguments[1]);
    });
    return r;
  };
  /** stub 自己定义里的形参，不算认不出 */
  const 是形参 = (n: ts.Node, 变量: string) => {
    for (let p = n.parent; p; p = p.parent) if (ts.isFunctionLike(p) && p.parameters.some((x) => x.name.getText(s) === 变量)) return true;
    return false;
  };
  const 组们: string[] = [];
  走(s, (n) => void (是装配(n) && 组们.push(`${文件}@${n.pos}`)));
  const 认不出: string[] = [];
  /** 收一个过滤写法；一条桩都没收出来的记进「认不出」 */
  const 认 = (e: ts.Expression, 内容: Parameters<typeof 收>[1]) => {
    const 前 = 桩.length;
    收(e, 内容);
    if (桩.length === 前 && !(ts.isIdentifier(e) && 是形参(e, e.text))) 认不出.push(`${path.relative(根, 文件)}:${行(e)} ${e.getText(s)}`);
  };
  const 收 = (e: ts.Expression, 内容: ts.Node | ts.Node[] | string | undefined): void => {
    const 加 = (re: RegExp, c = 内容, 全 = () => (typeof c === "string" ? null : 桩导出(s, c))) =>
      void 桩.push({ re, 位: `${path.relative(根, 文件)}:${行(e)}`, 组: 组号(文件, e), 名: [...名集(c)], 全 });
    // 自带的是动作文件路径：用例里写的是 补全动作桩(那份, …)，导出是全的
    // 手写名按调用处取；导出全集再加上那份动作文件的
    const 加公用 = (k: string) => 公用[k].forEach(([re, 自带]) => (自带 ? 加(re, 内容, () => new Set([...文件导出名(自带), ...名集(内容)])) : 加(re)));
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
      if ((调 === "stub" || 调 === "桩") && n.arguments[0]) 认(n.arguments[0], n.arguments[1]);
      if (调.endsWith(".onResolve")) {
        const o = n.arguments[0];
        const p = o && ts.isObjectLiteralExpression(o) ? o.properties.find((x) => x.name?.getText(s) === "filter") : undefined;
        if (p && ts.isPropertyAssignment(p)) {
          if (p.initializer.getText(s) !== "/.*/") 认(p.initializer, [...n.arguments.slice(1, 2), ...装载(n)]);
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
    // 只认 entryPoints 里的源码路径：别处的 path.resolve("src/…") 多是读源码做断言，当入口会走到不进包的文件
    if (ts.isStringLiteralLike(n) && /^(\.\/)?src\/.+\.tsx?$/.test(n.text)) {
      for (let p: ts.Node = n.parent; p; p = p.parent) {
        if (ts.isPropertyAssignment(p) && p.name.getText(s) === "entryPoints") 入口.push("./" + n.text.replace(/^\.\//, ""));
      }
    }
  });
  if (!入口.length && 桩.length) {
    走(s, (n) => {
      const t = 串(n);
      if (t) for (const m of t.matchAll(/from\s*["'](@\/[^"'\n]+)["']/g)) 入口.push(m[1]);
    });
  }
  return { 桩, 入口, 引, 认不出, 组们 };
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
const 引缓 = new Map<string, { 引: string[]; 名: Map<string, string[]> }>();
/** 打包后还剩的引用（先转译，去掉纯类型引用），以及每条静态引用要的名字 */
const 引们 = (f: string) => {
  let r = 引缓.get(f);
  if (!r) {
    let c = /\.[jt]sx?$/.test(f) ? fs.readFileSync(f, "utf8") : "";
    if (/\.tsx?$/.test(f)) {
      c = ts.transpileModule(c, { fileName: f, compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.Preserve } }).outputText;
    }
    r = { 引: c ? ts.preProcessFile(c, true, true).importedFiles.map((i) => i.fileName) : [], 名: new Map() };
    for (const n of c ? 解析("o.tsx", c).statements : []) {
      const 要: string[] = [];
      if (ts.isImportDeclaration(n) && n.importClause) {
        const { name, namedBindings: b } = n.importClause;
        if (name) 要.push("default");
        if (b && ts.isNamedImports(b)) 要.push(...b.elements.map((x) => (x.propertyName ?? x.name).text));
      } else if (ts.isExportDeclaration(n) && n.moduleSpecifier && n.exportClause && ts.isNamedExports(n.exportClause)) {
        要.push(...n.exportClause.elements.map((x) => (x.propertyName ?? x.name).text));
      } else continue;
      const i = ((n as ts.ImportDeclaration).moduleSpecifier as ts.StringLiteral).text;
      r.名.set(i, [...(r.名.get(i) ?? []), ...要]);
    }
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

/** 核一份用例。不打包或没有桩返回 null；有桩但取不出入口也返回 null，并记进传入的「跳过」；无名 = 桩一个导出名都没取到、源码里却写了导出 */
export function 核用例(文件: string, 源 = fs.readFileSync(文件, "utf8"), 跳过?: string[]): { 对不上: 对不上[]; 认不出: string[]; 无名: boolean; 缺名: string[]; 看不透: string[] } | null {
  if (!/esbuild|helpers\/project-detail-page/.test(源)) return null;
  const r = 读(文件, 源);
  const 组们 = [...r.组们];
  // 别的带 esbuild 的公用文件（*-kit）：它的桩只拿来比名字，不参与走图
  const 旁桩: 桩项[] = [];
  let 别处打包 = false;
  for (const x of r.引.filter((x) => x.startsWith(".") && !x.startsWith("./helpers/"))) {
    const f = path.resolve(path.dirname(文件), `${x}.ts`);
    if (!fs.existsSync(f)) continue;
    const 文 = fs.readFileSync(f, "utf8");
    if (!/from ["']esbuild["']/.test(文)) continue;
    别处打包 = true;
    const k = 读(f, 文);
    旁桩.push(...k.桩);
    组们.push(...k.组们);
  }
  // action-stubs 是工具函数，不是某份用例的桩
  for (const i of r.引.filter((x) => x.startsWith("./helpers/") && !x.endsWith("action-stubs"))) {
    const f = path.resolve(path.dirname(文件), `${i}.ts`);
    if (!fs.existsSync(f)) continue;
    const 文 = fs.readFileSync(f, "utf8");
    const h = 读(f, 文);
    组们.push(...h.组们);
    r.桩.push(...h.桩);
    r.入口.push(...h.入口);
    r.认不出.push(...h.认不出);
  }
  if (!r.桩.length && !r.认不出.length) return null;
  if (!r.入口.length) {
    跳过?.push(path.basename(文件));
    return null;
  }
  const 漏 = new Map<string, Set<string>>();
  const 看过 = new Set<string>();
  const 队: [string, string, string[]?][] = [...new Set(r.入口)].filter((x) => !x.startsWith("0")).map((x) => [x.startsWith("src/") ? `./${x}` : x, 根]);
  const 要过 = new Map<桩项, Map<string, Set<string>>>();
  const 分不清 = 别处打包 || 组们.length > 1;
  while (队.length) {
    const [i, 从, 要 = []] = 队.pop()!;
    const 接 = r.桩.find((x) => x.re.test(i));
    if (接) {
      const 按写法 = 要过.get(接) ?? new Map<string, Set<string>>();
      要过.set(接, 按写法.set(i, new Set([...(按写法.get(i) ?? []), ...要])));
      continue;
    }
    const q = 解(i, 从);
    if (!q) continue;
    if (服务端导出(q)) {
      漏.set(q, (漏.get(q) ?? new Set()).add(i));
      continue;
    }
    if (看过.has(q)) continue;
    看过.add(q);
    const { 引, 名 } = 引们(q);
    for (const j of 引) 队.push([j, path.dirname(q), 名.get(j)]);
  }
  const 缺名: string[] = [];
  const 看不透: string[] = [];
  for (const [x, 按写法] of 要过) {
    for (const [i, 要] of 按写法) {
      const 候选 = 分不清 ? [...r.桩, ...旁桩].filter((y) => y.re.test(i)) : [x];
      if (分不清 && !组们.every((g) => 候选.some((y) => y.组 === g || y.组 === null))) continue;
      const 全们 = 候选.map((y) => y.全());
      if (全们.some((有) => !有)) {
        看不透.push(...候选.filter((_, k) => !全们[k]).map((y) => y.位));
        continue;
      }
      const 缺 = [...要].filter((n) => !全们.some((有) => 有!.has(n))).sort();
      if (缺.length) 缺名.push(`${path.basename(文件)}：${i}（桩在 ${候选.map((y) => y.位).join("、")}）：缺 ${缺.join(",")}`);
    }
  }
  const 出: 对不上[] = [];
  for (const x of r.桩) {
    for (const [f, 写法] of 漏) {
      const 名 = x.名.filter((n) => 服务端导出(f)!.has(n));
      if (名.length) 出.push({ 位: x.位, 名, 写法: [...写法], 文件: path.relative(根, f) });
    }
  }
  const 无名 = r.桩.every((x) => !x.名.length) && /export (const|let|async|function|\{)/.test(源);
  return { 对不上: 出, 认不出: r.认不出, 无名, 缺名, 看不透: [...new Set(看不透)] };
}
