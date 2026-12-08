#!/usr/bin/env node
/**
 * 「只挪不改」核对（二阶段 1.2③ 拆巨型文件用）：拆前拆后顶层声明名 + 规范化文本哈希必须一致。
 *
 *   node scripts/ci/move-only-check.mjs --base <提交> --orig <被拆文件> --new <新文件> [--new <新文件> …]
 *
 * 1. 声明：拆前取 git show <基线>:<被拆文件>；拆后取 被拆文件 + 全部新文件（工作区）。
 *    顶层函数 / class / 变量（逐个变量）/ type / interface / enum，按 名字 → 哈希（含 export 标记，注释在声明文本里，保留）。
 *    纯 import 和 `export … from` 不算声明。两边键集合与哈希必须相等；同名声明出现在两个文件也报。
 * 2. 导出面：被拆文件拆后能对外给出的名字（自己声明的 export + export … from 转出的）必须包含拆前的全部导出名。
 * 3. 对外 import 零改动：`git diff --name-only <基线>` 加未跟踪文件，去掉被拆文件和新文件后必须为空。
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
const 有导出 = (n) => !!(ts.getCombinedModifierFlags?.(n) & ts.ModifierFlags.Export) || !!n.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);

/** 一段源码 → { 声明: Map<名字, 哈希>, 导出名: Set, 重复: string[] } */
export function 解析(源码, 文件名 = "x.ts") {
  const sf = ts.createSourceFile(文件名, 源码, ts.ScriptTarget.Latest, true, 文件名.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const 声明 = new Map();
  const 导出名 = new Set();
  const 重复 = [];
  const 加 = (名, 文本, 导出) => {
    if (声明.has(名)) 重复.push(名);
    声明.set(名, 哈希(文本));
    if (导出) 导出名.add(名);
  };
  for (const n of sf.statements) {
    if (ts.isImportDeclaration(n) || ts.isImportEqualsDeclaration(n)) continue;
    if (ts.isExportDeclaration(n)) {
      // export { a, b as c } from "…" / export { a }：只记对外名字；export * from 无法列名，记成 *:路径
      if (n.exportClause && ts.isNamedExports(n.exportClause)) n.exportClause.elements.forEach((e) => 导出名.add(e.name.text));
      else if (n.moduleSpecifier) 导出名.add("*:" + n.moduleSpecifier.getText());
      continue;
    }
    if (ts.isExportAssignment(n)) { 加("default", n.getText(), true); continue; }
    if (ts.isVariableStatement(n)) {
      const 导 = 有导出(n);
      const 种类 = n.declarationList.flags & ts.NodeFlags.Const ? "const" : n.declarationList.flags & ts.NodeFlags.Let ? "let" : "var";
      for (const d of n.declarationList.declarations) {
        if (ts.isIdentifier(d.name)) 加(d.name.text, `${导}|${种类}|${d.getText()}`, 导);
        else 加(`<解构@${d.getStart()}>`, `${导}|${种类}|${d.getText()}`, 导);
      }
      continue;
    }
    const 名 = n.name?.text ?? (有导出(n) && n.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword) ? "default" : null);
    if (名 && (ts.isFunctionDeclaration(n) || ts.isClassDeclaration(n) || ts.isTypeAliasDeclaration(n) || ts.isInterfaceDeclaration(n) || ts.isEnumDeclaration(n) || ts.isModuleDeclaration(n))) {
      加(名, n.getText(), 有导出(n));
      continue;
    }
    // 其他顶层语句（表达式等）按位置无关的文本记，防悄悄带进来或丢掉
    加(`<语句:${哈希(n.getText())}>`, n.getText(), false);
  }
  return { 声明, 导出名, 重复 };
}

/** 比对：拆前一份源码，拆后多份源码（第一份是被拆文件）。返回差异清单（空数组 = 0 差异） */
export function 比对(拆前源码, 拆后源码们) {
  const 差异 = [];
  const 前 = 解析(拆前源码);
  const 后声明 = new Map();
  for (const [i, s] of 拆后源码们.entries()) {
    const r = 解析(s);
    for (const [k, v] of r.声明) {
      if (后声明.has(k)) 差异.push(`重复声明（拆后出现在多个文件）：${k}`);
      后声明.set(k, v);
    }
    r.重复.forEach((k) => 差异.push(`同文件重复声明：${k}`));
    if (i === 0) 后声明.__orig = r.导出名;
  }
  for (const [k, v] of 前.声明) {
    if (!后声明.has(k)) 差异.push(`丢失声明：${k}`);
    else if (后声明.get(k) !== v) 差异.push(`声明内容变了：${k}`);
  }
  for (const k of 后声明.keys()) if (!前.声明.has(k)) 差异.push(`多出声明：${k}`);
  const 后导出 = 后声明.__orig ?? new Set();
  for (const k of 前.导出名) if (!后导出.has(k)) 差异.push(`被拆文件对外导出少了：${k}`);
  return 差异;
}

/** 对外 import 零改动：改动文件清单里除被拆文件和新文件外必须为空 */
export function 外部改动(改动文件们, 允许们) {
  const 允许 = new Set(允许们.map((p) => path.normalize(p)));
  return 改动文件们.filter((f) => f && !允许.has(path.normalize(f))).map((f) => `被拆文件和新文件之外有改动：${f}`);
}

function git(args, cwd) {
  return execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 1 << 28 });
}

function main() {
  const a = process.argv.slice(2);
  let base = "", orig = "";
  const 新 = [];
  for (let i = 0; i < a.length; i++) {
    if (a[i] === "--base") base = a[++i];
    else if (a[i] === "--orig") orig = a[++i];
    else if (a[i] === "--new") 新.push(a[++i]);
  }
  if (!base || !orig || !新.length) {
    console.error("用法：node scripts/ci/move-only-check.mjs --base <提交> --orig <被拆文件> --new <新文件> [--new …]");
    process.exit(2);
  }
  const root = git(["rev-parse", "--show-toplevel"], process.cwd()).trim();
  const 前 = git(["show", `${base}:${orig}`], root);
  const 后 = [orig, ...新].map((f) => fs.readFileSync(path.join(root, f), "utf8"));
  const 差异 = 比对(前, 后);
  const 改 = [
    ...git(["diff", "--name-only", base], root).split("\n"),
    ...git(["ls-files", "--others", "--exclude-standard"], root).split("\n"),
  ];
  差异.push(...外部改动(改, [orig, ...新]));
  const 前解 = 解析(前), 后解 = 解析(后[0]);
  console.log(`拆前声明 ${前解.声明.size} 个；拆后被拆文件留 ${后解.声明.size} 个，新文件 ${新.length} 个`);
  if (差异.length) {
    差异.forEach((d) => console.log("差异：" + d));
    console.log(`共 ${差异.length} 处差异`);
    process.exit(1);
  }
  console.log("声明与函数体 0 差异；导出面 0 差异；外部文件 0 改动");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
