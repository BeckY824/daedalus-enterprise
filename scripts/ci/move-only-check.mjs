#!/usr/bin/env node
/**
 * 「只挪不改」核对（二阶段 1.2③ 拆巨型文件用）：拆前拆后顶层声明名 + 规范化文本哈希必须一致。
 *
 *   node scripts/ci/move-only-check.mjs [--base <提交>] --orig <被拆文件> --new <新文件> [--new …] [--allow <路径> …]
 *   --base 不传 = git merge-base ent/main HEAD；--allow 把本 PR 自带的工具文件（脚本本身、生成脚本）排除在外部改动检查外。
 *
 * 1. 声明：拆前取 git show <基线>:<被拆文件>；拆后取 被拆文件 + 全部新文件（工作区）。
 *    顶层函数 / class / 变量（逐个变量）/ type / interface / enum，按 「种类:名字」（值 / 类型 / 命名空间分开）→ 哈希（export 关键字不进哈希，前导注释 / JSDoc 并进哈希；
 *    每个文件第一条语句前导注释里与语句之间隔了空行的文件头注释不算）。纯 import 和 `export … from` 不算声明。
 *    两边键集合与哈希必须相等；同名声明出现在两个文件也报。文件开头的 "use server" / "use client" 指令单独按文件记，不进声明表：
 *    被拆文件有指令的，每个放了 export async function 的文件都要有同样指令。
 *    import 解析成绝对路径再比：拆前每个外部模块（含副作用 import、export … from）拆后都要还在；新文件不准 import 被拆文件。
 *    解析不通（语法错）直接退出码 2。
 *    同键多段（函数重载、interface / namespace 合并）按出现顺序拼起来算；导出状态单独比：导出→非导出报差异，非导出→导出只列「提示」；
 *    export = 与 export default 分开记；export { a } from "./x" 要核 ./x 真的声明了 a。
 * 2. 导出面：被拆文件拆后能对外给出的名字（自己声明的 export + export … from 转出的）必须包含拆前的全部导出名。
 * 2.5 拆后新增的外部模块、新增的文件指令、丢失的 import 绑定名（{a as b}）都报；--new 的文件基线里已存在也报；
 *    --allow 只收 scripts/、tests/ 开头的路径，否则退出码 2，并打印「已豁免」清单；基线已有的文件只有 scripts/ci/、tests/ 下的能豁免，其余单独报差异；
 *    任一参数缺值退出码 2。拆后新增 import 绑定（外部须在拆前集合里；内部须同名且是挪过来的声明）、外部转出（源名|模块|对外名）与拆前必须相等。
 * 3. 对外 import 零改动：`git diff --no-renames --name-only <基线>` 加未跟踪文件，去掉被拆文件、新文件和 --allow 后必须为空。
 * 差异逐行打印，0 差异退 0，有差异退 1。
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");

const 规范 = (s) => s.replace(/\r\n/g, "\n").trim();
const 哈希 = (s) => crypto.createHash("sha256").update(规范(s)).digest("hex").slice(0, 16);

const 脚本种类 = (文件名) =>
  /\.tsx$/.test(文件名) ? ts.ScriptKind.TSX : /\.jsx$/.test(文件名) ? ts.ScriptKind.JSX : /\.(m|c)?js$/.test(文件名) ? ts.ScriptKind.JS : ts.ScriptKind.TS;

/** 模块说明符 → 去扩展名 / index 的绝对路径；非相对路径（包名、别名）原样 */
const 模块键 = (说明符, 文件名) =>
  说明符.startsWith(".") ? path.resolve(path.dirname(文件名), 说明符).replace(/\.(m|c)?[jt]sx?$/, "").replace(/\/index$/, "") : 说明符;
const 文件键 = (f) => path.resolve(f).replace(/\.(m|c)?[jt]sx?$/, "").replace(/\/index$/, "");

/** 第一条语句的前导注释里，与后面隔了空行的算文件头注释，返回应保留的起点 */
function 保留起点(sf, n, 是首条) {
  if (!是首条) return n.pos;
  const 段 = ts.getLeadingCommentRanges(sf.text, n.pos) ?? [];
  let 切 = -1;
  for (let i = 0; i < 段.length; i++) {
    const 下 = i + 1 < 段.length ? 段[i + 1].pos : n.getStart(sf);
    if ((sf.text.slice(段[i].end, 下).match(/\n/g) ?? []).length >= 2) 切 = i;
  }
  return 切 < 0 ? n.pos : 切 + 1 < 段.length ? 段[切 + 1].pos : n.getStart(sf);
}

/** 去掉 export 关键字后的声明文本（export 状态不进哈希，单独比） */
function 去导出文本(sf, n) {
  const ms = (n.modifiers ?? []).filter((m) => m.kind === ts.SyntaxKind.ExportKeyword);
  let t = n.getText(sf);
  const 起 = n.getStart(sf);
  for (const m of [...ms].reverse()) {
    let 止 = m.end;
    while (/\s/.test(sf.text[止] ?? "")) 止++;
    t = t.slice(0, m.getStart(sf) - 起) + t.slice(止 - 起);
  }
  return t;
}

const 有修饰 = (n, kind) => !!n.modifiers?.some((m) => m.kind === kind);

/** 一段源码 → { 声明, 导出名, 导出态, 指令, 有异步导出, 模块们, 副作用们, 转出们, 绑定们 } ；语法错抛错（退出码 2）
 *  声明：键 = 「值|类型|命名空间:名字」，值 = 同键各段（重载 / 同名 const+type 分键 / interface 合并 / namespace 合并）按出现顺序拼起来算的哈希；
 *  导出态：键 → "named" | "default" | "none"（export 关键字不进哈希，单独比）。 */
export function 解析(源码, 文件名 = "x.ts") {
  const sf = ts.createSourceFile(文件名, 源码, ts.ScriptTarget.Latest, true, 脚本种类(文件名));
  if (sf.parseDiagnostics?.length) {
    const d = sf.parseDiagnostics[0];
    const { line } = sf.getLineAndCharacterOfPosition(d.start ?? 0);
    throw new Error(`解析失败 ${文件名}:${line + 1} ${ts.flattenDiagnosticMessageText(d.messageText, "\n")}`);
  }
  const 指令 = [];
  const 模块们 = new Set();
  const 副作用们 = new Set();
  const 转出们 = []; // { 源名, 模块 }
  let 有异步导出 = false;
  const 段们 = new Map(); // 键 → [哈希…]
  const 导出态 = new Map();
  const 导出名 = new Set();
  const 本地转出 = []; // [本地名, 对外名]
  const 加 = (种类, 名, 文本, 态, 对外名) => {
    const 键 = `${种类}:${名}`;
    if (!段们.has(键)) 段们.set(键, []);
    段们.get(键).push(哈希(文本));
    const 旧 = 导出态.get(键) ?? "none";
    if (旧 === "none") 导出态.set(键, 态);
    if (态 !== "none") 导出名.add(对外名 ?? 名);
  };
  let 指令段 = true;
  let 首条 = true; // 指令之后的第一条非指令语句才算首条（其前导注释里的文件头注释不进哈希）
  const 绑定们 = new Set();
  const 绑定详情 = []; // { 模块, 导入名, 本地名 }
  const 异步名 = new Set();
  for (const n of sf.statements) {
    if (指令段 && ts.isExpressionStatement(n) && ts.isStringLiteral(n.expression)) { 指令.push(n.expression.text); continue; }
    指令段 = false;
    const 前导 = sf.text.slice(保留起点(sf, n, 首条), n.getStart(sf));
    首条 = false;
    const 文 = (t) => 前导 + t;
    if (ts.isImportDeclaration(n)) {
      const m = 模块键(n.moduleSpecifier.text, 文件名);
      模块们.add(m);
      if (!n.importClause) 副作用们.add(m);
      else {
        const c = n.importClause;
        const 记 = (导入名, 本地名, 仅类型 = false) => { 绑定们.add(`${m}#${仅类型 ? "type " : ""}${导入名}>${本地名}`); 绑定详情.push({ 模块: m, 导入名, 本地名 }); };
        if (c.name) 记("default", c.name.text, c.isTypeOnly);
        if (c.namedBindings && ts.isNamespaceImport(c.namedBindings)) 记("*", c.namedBindings.name.text, c.isTypeOnly);
        else if (c.namedBindings) for (const e of c.namedBindings.elements) 记((e.propertyName ?? e.name).text, e.name.text, c.isTypeOnly || e.isTypeOnly);
      }
      continue;
    }
    if (ts.isImportEqualsDeclaration(n)) {
      const 本 = n.name.text;
      if (ts.isExternalModuleReference(n.moduleReference) && ts.isStringLiteral(n.moduleReference.expression)) {
        const m = 模块键(n.moduleReference.expression.text, 文件名);
        模块们.add(m);
        绑定们.add(`${m}#=>${本}`); 绑定详情.push({ 模块: m, 导入名: "=", 本地名: 本 });
      } else {
        const m = `<entity>${n.moduleReference.getText(sf)}`;
        绑定们.add(`${m}#=>${本}`); 绑定详情.push({ 模块: m, 导入名: "=", 本地名: 本 });
      }
      continue;
    }
    if (ts.isExportDeclaration(n)) {
      const 模 = n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier) ? 模块键(n.moduleSpecifier.text, 文件名) : null;
      if (模) 模块们.add(模);
      // export { a, b as c } from "…" / export { a }：记对外名字，转出记（源名、模块、对外名）三元组；
      // export * as ns from "…" 记对外名 ns（源名 *）；export * from 无法列名，记成 *:模块键
      if (n.exportClause && ts.isNamedExports(n.exportClause)) {
        for (const e of n.exportClause.elements) {
          导出名.add(e.name.text);
          if (模) 转出们.push({ 源名: (e.propertyName ?? e.name).text, 模块: 模, 对外名: e.name.text });
          else 本地转出.push([(e.propertyName ?? e.name).text, e.name.text]);
        }
      } else if (n.exportClause && ts.isNamespaceExport(n.exportClause)) {
        导出名.add(n.exportClause.name.text);
        if (模) 转出们.push({ 源名: "*", 模块: 模, 对外名: n.exportClause.name.text });
      } else if (模) {
        导出名.add("*:" + 模);
        转出们.push({ 源名: "*", 模块: 模, 对外名: "*" });
      }
      continue;
    }
    if (ts.isExportAssignment(n)) {
      // export = 与 export default 分开记
      const 名 = n.isExportEquals ? "export=" : "default";
      加("值", 名, 文(n.getText()), n.isExportEquals ? "named" : "default");
      // export default async () => … / async function () {} 也是异步导出
      let e = n.expression;
      while (ts.isParenthesizedExpression(e)) e = e.expression;
      if ((ts.isArrowFunction(e) || ts.isFunctionExpression(e)) && 有修饰(e, ts.SyntaxKind.AsyncKeyword)) 有异步导出 = true;
      continue;
    }
    if (ts.isVariableStatement(n)) {
      const 导 = 有修饰(n, ts.SyntaxKind.ExportKeyword);
      const 种类 = n.declarationList.flags & ts.NodeFlags.Const ? "const" : n.declarationList.flags & ts.NodeFlags.Let ? "let" : "var";
      const 声明前缀 = 有修饰(n, ts.SyntaxKind.DeclareKeyword) ? "declare|" : "";
      for (const d of n.declarationList.declarations) {
        const 初 = d.initializer && ts.isParenthesizedExpression(d.initializer) ? d.initializer.expression : d.initializer;
        if (初 && (ts.isArrowFunction(初) || ts.isFunctionExpression(初)) && 有修饰(初, ts.SyntaxKind.AsyncKeyword) && ts.isIdentifier(d.name)) {
          if (导) 有异步导出 = true;
          异步名.add(d.name.text);
        }
        const 内容 = 文(`${声明前缀}${种类}|${d.getText()}`);
        const 名 = ts.isIdentifier(d.name) ? d.name.text : `<解构:${哈希(d.getText())}>`;
        加("值", 名, 内容, 导 ? "named" : "none");
      }
      continue;
    }
    const 默认 = 有修饰(n, ts.SyntaxKind.DefaultKeyword);
    const 名 = n.name?.text ?? (默认 ? "default" : null);
    const 类型类 = ts.isTypeAliasDeclaration(n) || ts.isInterfaceDeclaration(n);
    const 值类 = ts.isFunctionDeclaration(n) || ts.isClassDeclaration(n) || ts.isEnumDeclaration(n);
    if (名 && (类型类 || 值类 || ts.isModuleDeclaration(n))) {
      const 导 = 有修饰(n, ts.SyntaxKind.ExportKeyword);
      if (ts.isFunctionDeclaration(n) && 有修饰(n, ts.SyntaxKind.AsyncKeyword)) {
        if (导) 有异步导出 = true;
        异步名.add(名);
      }
      const 种类 = 类型类 ? "类型" : 值类 ? "值" : "命名空间";
      加(种类, 名, 文(去导出文本(sf, n)), 导 ? (默认 ? "default" : "named") : "none", 默认 ? "default" : 名);
      continue;
    }
    // 其他顶层语句（表达式等）按位置无关的文本记，防悄悄带进来或丢掉
    加("语句", 哈希(n.getText()), 文(n.getText()), "none");
  }
  // export { a } / export { a as b } 本地转出：把同名各种类的声明标成已导出
  for (const [本, 外] of 本地转出) {
    if (异步名.has(本)) 有异步导出 = true;
    for (const 键 of 段们.keys()) {
      if (键.slice(键.indexOf(":") + 1) === 本 && (导出态.get(键) ?? "none") === "none") 导出态.set(键, 外 === "default" ? "default" : "named");
    }
  }
  const 声明 = new Map([...段们].map(([k, v]) => [k, 哈希(v.join("\n"))]));
  return { 声明, 导出名, 导出态, 指令, 有异步导出, 模块们, 副作用们, 转出们, 绑定们, 绑定详情, 本地转出 };
}

/** 比对：拆前一份源码，拆后多份源码（第一份是被拆文件）。返回 { 差异, 提示 }；差异为空 = 0 差异，提示只列出不算差异 */
export function 比对带提示(拆前源码, 拆后源码们, 文件名们 = 拆后源码们.map((_, i) => (i === 0 ? "/virt/orig.ts" : `/virt/new${i}.ts`))) {
  const 差异 = [];
  const 提示 = [];
  const 前 = 解析(拆前源码, 文件名们[0]);
  const 解后 = 拆后源码们.map((src, i) => 解析(src, 文件名们[i]));
  const 内部 = new Set(文件名们.map(文件键));
  const 文件表0 = new Map(文件名们.map((f, i) => [文件键(f), 解后[i]]));
  // import：拆前每个外部模块拆后都要还在；副作用 import 必须保留；新文件不准 import 被拆文件
  const 后模块 = new Set(解后.flatMap((r) => [...r.模块们]));
  const 后副作用 = new Set(解后.flatMap((r) => [...r.副作用们]));
  for (const m of 前.模块们) if (!内部.has(m) && !后模块.has(m)) 差异.push(`import 丢失：${m}`);
  for (const m of 前.副作用们) if (!内部.has(m) && !后副作用.has(m)) 差异.push(`副作用 import 丢失：${m}`);
  for (const m of 后模块) if (!内部.has(m) && !前.模块们.has(m)) 差异.push(`拆后新增外部依赖：${m}`);
  const 后绑定 = new Set(解后.flatMap((r) => [...r.绑定们]));
  for (const b of 前.绑定们) if (!后绑定.has(b)) 差异.push(`import 绑定丢失：${b}`);
  // 新增绑定：外部绑定（模块+导入名+本地名）必须在拆前集合里；指向内部文件的要求导入名 = 本地名，且确是挪过来的声明
  const 前声明名 = new Set([...前.声明.keys()].map((k) => k.slice(k.indexOf(":") + 1)));
  解后.forEach((r, i) => {
    for (const { 模块, 导入名, 本地名 } of r.绑定详情) {
      if (!内部.has(模块)) {
        if (!前.绑定们.has(`${模块}#${导入名}>${本地名}`)) 差异.push(`拆后新增 import 绑定（拆前没有）：${模块}#${导入名}>${本地名}，在 ${文件名们[i]}`);
        continue;
      }
      const 目标 = 文件表0.get(模块);
      if (导入名 !== 本地名) 差异.push(`内部 import 改了名字（${导入名} → ${本地名}）：${文件名们[i]} 从 ${模块}`);
      else if (!前声明名.has(导入名) || !目标 || !目标.导出名.has(导入名) || ![...目标.声明.keys()].some((k) => k.slice(k.indexOf(":") + 1) === 导入名)) 差异.push(`内部 import 的 ${导入名} 不是挪过来的声明：${文件名们[i]} 从 ${模块}`);
    }
  });
  解后.forEach((r, i) => { if (i > 0 && r.模块们.has(文件键(文件名们[0]))) 差异.push(`新文件 import 了被拆文件（循环依赖风险）：${文件名们[i]}`); });
  // 指令
  for (const d of 前.指令) {
    解后.forEach((r, i) => { if (r.有异步导出 && !r.指令.includes(d)) 差异.push(`缺指令 "${d}"：${文件名们[i]}`); });
  }
  解后.forEach((r, i) => { for (const d of r.指令) if (!前.指令.includes(d)) 差异.push(`新增指令 "${d}"（拆前没有）：${文件名们[i]}`); });
  // 新文件里出现外部模块的 export … from 一律报；外部转出只许留在被拆文件
  解后.forEach((r, i) => { if (i > 0) for (const t of r.转出们) if (!内部.has(t.模块)) 差异.push(`新文件里有外部模块转出：${文件名们[i]} 从 ${t.模块} 转出 ${t.源名}`); });
  // 转出改名对（源名≠对外名）：拆后所有文件的本地转出、内部 export … from 里的，必须在拆前同样收集到的集合里
  const 改名对 = (r, 取内部) => [...r.本地转出, ...(取内部 ? r.转出们.filter((t) => 内部.has(t.模块) && t.源名 !== "*").map((t) => [t.源名, t.对外名]) : [])].filter(([a, b]) => a !== b).map(([a, b]) => `${a}>${b}`);
  const 前改名 = new Set(改名对(前, true));
  解后.forEach((r, i) => { for (const k of 改名对(r, true)) if (!前改名.has(k)) 差异.push(`转出改名（源名>对外名）拆前没有：${k}，在 ${文件名们[i]}`); });
  // 转出路径：export { a } from "./x" 指向拆后文件的，该文件必须真的声明了（或自己转出）a
  const 文件表 = new Map(文件名们.map((f, i) => [文件键(f), 解后[i]]));
  解后.forEach((r, i) => {
    for (const { 源名, 模块 } of r.转出们) {
      const 目标 = 文件表.get(模块);
      if (!目标 || 源名 === "*") continue; // 外部模块的转出由下面的三元组核对
      const 有 = [...目标.声明.keys()].some((k) => k.slice(k.indexOf(":") + 1) === 源名) || 目标.导出名.has(源名);
      if (!有) 差异.push(`转出路径不对：${文件名们[i]} 从 ${模块} 转出 ${源名}，但该文件没有这个声明`);
    }
  });
  // 外部转出三元组（源名、模块、对外名）：拆前集合 = 拆后被拆文件顺内部转出链能找到的集合（不多不少）
  const 追名 = (文件, 名, 见) => {
    const 结果 = [];
    if (见.has(文件) ) return 结果;
    见 = new Set([...见, 文件]);
    for (const t of 文件.转出们) {
      if (t.对外名 !== 名) continue;
      if (!内部.has(t.模块)) 结果.push({ 源名: t.源名, 模块: t.模块 });
      else if (t.源名 !== "*") { const 下 = 文件表.get(t.模块); if (下) 结果.push(...追名(下, t.源名, 见)); }
    }
    return 结果;
  };
  const 追星 = (文件, 见) => {
    const 结果 = [];
    if (见.has(文件)) return 结果;
    见 = new Set([...见, 文件]);
    for (const t of 文件.转出们) {
      if (!内部.has(t.模块)) 结果.push(`${t.源名}|${t.模块}|${t.对外名}`);
      else if (t.源名 === "*" && t.对外名 === "*") { const 下 = 文件表.get(t.模块); if (下) 结果.push(...追星(下, 见)); }
    }
    return 结果;
  };
  const 前转出 = new Set(前.转出们.filter((t) => !内部.has(t.模块)).map((t) => `${t.源名}|${t.模块}|${t.对外名}`));
  const 后转出 = new Set();
  for (const t of 解后[0].转出们) {
    if (!内部.has(t.模块)) 后转出.add(`${t.源名}|${t.模块}|${t.对外名}`);
    else if (t.源名 === "*" && t.对外名 === "*") { const 下 = 文件表.get(t.模块); if (下) 追星(下, new Set([解后[0]])).forEach((x) => 后转出.add(x)); }
    else if (t.源名 !== "*") { const 下 = 文件表.get(t.模块); if (下) 追名(下, t.源名, new Set([解后[0]])).forEach((x) => 后转出.add(`${x.源名}|${x.模块}|${t.对外名}`)); }
  }
  for (const k of 前转出) if (!后转出.has(k)) 差异.push(`外部转出少了或变了（源名|模块|对外名）：${k}`);
  for (const k of 后转出) if (!前转出.has(k)) 差异.push(`外部转出多了或变了（源名|模块|对外名）：${k}`);
  // 提示：新文件与被拆文件不同目录、含相对路径依赖的写法
  解后.forEach((_, i) => {
    if (i > 0 && path.dirname(文件名们[i]) !== path.dirname(文件名们[0]) && /require\(\s*["'`]\.\/|__dirname|import\.meta\.url|new URL\(\s*["'`]\.\//.test(拆后源码们[i]))
      提示.push(`新文件与被拆文件不同目录，且含 require("./ / __dirname / import.meta.url / new URL("./ 一类相对路径写法，挪动后路径可能失效，请人工确认：${文件名们[i]}`);
  });
  const 后声明 = new Map();
  const 后态 = new Map();
  for (const r of 解后) {
    for (const [k, v] of r.声明) {
      if (后声明.has(k)) 差异.push(`重复声明（拆后出现在多个文件）：${k}`);
      后声明.set(k, v);
      后态.set(k, r.导出态.get(k) ?? "none");
    }
  }
  for (const [k, v] of 前.声明) {
    if (!后声明.has(k)) 差异.push(`丢失声明：${k}`);
    else if (后声明.get(k) !== v) 差异.push(`声明内容变了：${k}`);
    if (!后声明.has(k)) continue;
    const 前态 = 前.导出态.get(k) ?? "none", 后 = 后态.get(k);
    if (前态 !== "none" && 后 === "none") 差异.push(`导出变成非导出：${k}`);
    else if (前态 !== "none" && 前态 !== 后) 差异.push(`导出方式变了（${前态} → ${后}）：${k}`);
    else if (前态 === "none" && 后 !== "none") 提示.push(`非导出变成导出：${k}`);
  }
  for (const k of 后声明.keys()) if (!前.声明.has(k)) 差异.push(`多出声明：${k}`);
  const 后导出 = 解后[0].导出名;
  for (const k of 前.导出名) if (!k.startsWith("*:") && !后导出.has(k)) 差异.push(`被拆文件对外导出少了：${k}`);
  return { 差异, 提示 };
}

export function 比对(拆前源码, 拆后源码们, 文件名们) {
  return 比对带提示(拆前源码, 拆后源码们, 文件名们).差异;
}

/** 对外 import 零改动：改动文件清单里除被拆文件和新文件外必须为空 */
export function 外部改动(改动文件们, 允许们) {
  const 允许 = new Set(允许们.map((p) => path.normalize(p)));
  return 改动文件们.filter((f) => f && !允许.has(path.normalize(f))).map((f) => `被拆文件和新文件之外有改动：${f}`);
}

/** --allow 只收 scripts/、tests/ 开头（相对仓库根）；返回不合规的 */
export function 豁免不合规(允许们) {
  return 允许们.filter((p) => {
    const n = path.normalize(p);
    return path.isAbsolute(n) || n.startsWith("..") || !(n.startsWith("scripts" + path.sep) || n.startsWith("tests" + path.sep));
  });
}

/** --allow 里基线已有、且不在 scripts/ci/、tests/ 下的文件：不豁免（改动会报差异，scripts/ 下有正式库写入脚本）。基线有 = (路径) => boolean */
export function 豁免未生效(允许们, 基线有) {
  return 允许们.filter((p) => {
    const n = path.normalize(p);
    return !(n.startsWith(path.join("scripts", "ci") + path.sep) || n.startsWith("tests" + path.sep)) && 基线有(n);
  });
}

/** --new 的文件基线里已存在不算新文件（防当豁免口子）。基线有 = (路径) => boolean */
export function 新文件基线已存在(新们, 基线有) {
  return 新们.filter((f) => 基线有(f)).map((f) => `--new 的文件基线里已存在（不算新文件）：${f}`);
}

function git(args, cwd) {
  return execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 1 << 28 });
}

function main() {
  const a = process.argv.slice(2);
  let base = "", orig = "";
  const 新 = [], 允许们 = [];
  let 缺参 = "";
  const 取 = (i) => { if (a[i + 1] === undefined || a[i + 1].startsWith("--")) { 缺参 ||= a[i]; return ""; } return a[i + 1]; };
  for (let i = 0; i < a.length; i++) {
    if (a[i] === "--base") base = 取(i), i++;
    else if (a[i] === "--orig") orig = 取(i), i++;
    else if (a[i] === "--new") 新.push(取(i)), i++;
    else if (a[i] === "--allow") 允许们.push(取(i)), i++;
  }
  if (缺参) console.error(`${缺参} 后面缺参数`);
  if (缺参 || !orig || !新.length || 新.includes("") || 允许们.includes("")) {
    console.error("用法：node scripts/ci/move-only-check.mjs [--base <提交，默认 git merge-base ent/main HEAD>] --orig <被拆文件> --new <新文件> [--new …] [--allow <本 PR 自带的工具文件> …]");
    process.exit(2);
  }
  const root = git(["rev-parse", "--show-toplevel"], process.cwd()).trim();
  if (!base) base = git(["merge-base", "ent/main", "HEAD"], root).trim();
  const 相对 = (p) => path.relative(root, path.resolve(process.cwd(), p));
  orig = 相对(orig);
  新.forEach((f, i) => { 新[i] = 相对(f); });
  const 基线有 = (f) => { try { execFileSync("git", ["cat-file", "-e", `${base}:${f}`], { cwd: root, stdio: "ignore" }); return true; } catch { return false; } };
  const 全部豁免 = 允许们.map(相对);
  const 坏 = 豁免不合规(全部豁免);
  if (坏.length) {
    console.error(`--allow 只接受 scripts/、tests/ 开头的路径，不合规：${坏.join("、")}`);
    process.exit(2);
  }
  const 未生效 = 豁免未生效(全部豁免, 基线有);
  const 豁免 = 全部豁免.filter((p) => !未生效.includes(p));
  if (豁免.length) console.log(`已豁免：${豁免.join("、")}`);
  if (未生效.length) console.log(`未豁免（基线已有的 scripts/ 文件，改动会报差异）：${未生效.join("、")}`);
  const 前 = git(["show", `${base}:${orig}`], root);
  const 后 = [orig, ...新].map((f) => fs.readFileSync(path.join(root, f), "utf8"));
  const 文件名们 = [orig, ...新].map((f) => path.join(root, f));
  let 差异, 提示;
  try {
    ({ 差异, 提示 } = 比对带提示(前, 后, 文件名们));
  } catch (e) {
    console.error(String(e.message ?? e));
    process.exit(2);
  }
  const 改 = [
    ...git(["diff", "--no-renames", "--name-only", base], root).split("\n"),
    ...git(["ls-files", "--others", "--exclude-standard"], root).split("\n"),
  ];
  差异.push(...外部改动(改, [orig, ...新, ...豁免]));
  // --new 不能当豁免口子：基线里已存在的文件不算「新文件」
  差异.push(...新文件基线已存在(新, 基线有));
  const 前解 = 解析(前, path.join(root, orig)), 后解 = 解析(后[0], path.join(root, orig));
  console.log(`拆前声明 ${前解.声明.size} 个；拆后被拆文件留 ${后解.声明.size} 个，新文件 ${新.length} 个`);
  提示.forEach((t) => console.log("提示：" + t));
  if (差异.length) {
    差异.forEach((d) => console.log("差异：" + d));
    console.log(`共 ${差异.length} 处差异`);
    process.exit(1);
  }
  console.log("声明与函数体 0 差异；导出面 0 差异；外部文件 0 改动");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
