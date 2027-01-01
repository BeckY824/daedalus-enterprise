#!/usr/bin/env node
/**
 * 拨钟再跑的挑文件（T-1294、T-1725）：这次改过的单测里，只换了引用路径 / 注释 / 空行的不用拨钟再跑。
 *   node scripts/ci/clock-pick.mjs <基线提交> <测试文件…>
 *   标准输出：要照跑的文件，一行一个；标准错误：跳过几份、哪几份。
 * 判法：两边各按语法树逐个记号比（注释、空白不算；@vitest- 开头的指示注释算），只许三类不同：
 *   ① 字符串（import、vi.mock、读源码的路径等）：旧的指向基线里的某个文件，新的指向它改名后（或没挪的同一个）文件；
 *   ② 顶层 import { … }：整句拆开按「导入名、本地名」合起来比（一句拆成两个模块、顺序换了都算改路径）；包名要一样，仓库内路径要指得到文件；
 *   ③ 桩匹配式：stub(…) 第一个参数、esbuild 的 filter: 里直接写的正则。
 * 其余任何不同、新增的文件、解析不了的，一律照跑。
 * 同名导入换了模块也算改路径（不核是不是改名后的那个文件，一个模块拆成两个认得出）；漏掉的批末有全套拨钟兜底。
 * move-only-check.mjs 比的是顶层声明、import 只看有没有丢，认不出用例里的 vi.mock 路径，所以没复用。
 */
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ts = createRequire(import.meta.url)("typescript");

const 是桩匹配式 = (n) => {
  const p = n.parent;
  if (ts.isCallExpression(p)) return ts.isIdentifier(p.expression) && p.expression.text === "stub" && p.arguments[0] === n;
  return ts.isPropertyAssignment(p) && p.name.getText() === "filter";
};

/** 源码 → 记号序列；解析不了返回 null */
function 记号(源码, 文件名, 文件们) {
  const sf = ts.createSourceFile(文件名, 源码, ts.ScriptTarget.Latest, true, /x$/.test(文件名) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  if (sf.parseDiagnostics?.length) return null;
  const 出 = (源码.match(/@vitest-[^\n*]*/g) ?? []).map((t) => ({ 种: "指示", 值: t.trim() }));
  const 引入 = []; // 顶层 import { … } 的逐个名字，最后排序比
  const 走 = (n) => {
    const 名单 = ts.isImportDeclaration(n) && !n.importClause?.name && n.importClause?.namedBindings;
    if (名单 && ts.isNamedImports(名单)) {
      const 模 = n.moduleSpecifier.text;
      const 源 = /^(\.|@\/)/.test(模) && 指向(模, 文件名, 文件们) ? "仓库内" : 模;
      for (const e of 名单.elements) 引入.push(`${源} ${n.importClause.isTypeOnly || e.isTypeOnly ? "type " : ""}${(e.propertyName ?? e.name).text}>${e.name.text}`);
      return;
    }
    if (n.kind >= ts.SyntaxKind.FirstJSDocNode && n.kind <= ts.SyntaxKind.LastJSDocNode) return;
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) return void 出.push({ 种: `串${n.kind}`, 值: n.text, 串: true });
    if (ts.isRegularExpressionLiteral(n)) return void 出.push({ 种: "正则", 值: n.text, 桩: 是桩匹配式(n) });
    const 子 = n.getChildren(sf);
    if (!子.length) return void 出.push({ 种: n.kind, 值: n.getText(sf) });
    出.push({ 种: n.kind, 值: "(" });
    子.forEach(走);
    出.push({ 种: n.kind, 值: ")" });
  };
  走(sf);
  return 出.concat(引入.sort().map((值) => ({ 种: "引入", 值 })));
}

const 后缀 = ["", ".ts", ".tsx", ".js", ".mjs", ".json", "/index.ts", "/index.tsx"];

/** 字符串指向仓库里的哪个文件；认不出返回 undefined */
function 指向(串, 所在, 文件们) {
  const 底 = 串.startsWith("@/") ? ["src/" + 串.slice(2)] : 串.startsWith(".") ? [path.posix.join(path.posix.dirname(所在), 串)] : [串, "src/" + 串];
  for (const b of 底) for (const e of 后缀) if (文件们.has(b + e)) return b + e;
}

/** true = 两份只差引用路径、注释、空行 */
export function 只换了路径(旧源码, 新源码, { 旧名, 新名, 旧文件, 新文件, 改名 }) {
  const 前 = 记号(旧源码, 旧名, 旧文件), 后 = 记号(新源码, 新名, 新文件);
  if (!前 || !后 || 前.length !== 后.length) return false;
  return 前.every((a, i) => {
    const b = 后[i];
    if (a.种 !== b.种) return false;
    if (a.值 === b.值) return true;
    if (a.桩 && b.桩) return true;
    if (!a.串) return false;
    const f = 指向(a.值, 旧名, 旧文件), g = 指向(b.值, 新名, 新文件);
    return !!f && !!g && (改名.get(f) ?? f) === g;
  });
}

function main() {
  const [base, ...files] = process.argv.slice(2);
  if (!base) {
    console.error("用法：node scripts/ci/clock-pick.mjs <基线提交> <测试文件…>");
    process.exit(2);
  }
  const git = (...a) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 1 << 28 });
  const 列 = (rev) => new Set(git("ls-tree", "-r", "-z", "--name-only", rev).split("\0"));
  const 旧文件 = 列(base), 新文件 = 列("HEAD");
  const 改名 = new Map();
  const 段 = git("diff", "-M", "-l0", "--name-status", "-z", base, "HEAD").split("\0");
  for (let i = 0; i + 1 < 段.length; ) {
    if (/^[RC]/.test(段[i])) {
      if (段[i][0] === "R") 改名.set(段[i + 1], 段[i + 2]);
      i += 3;
    } else i += 2;
  }
  const 原名 = new Map([...改名].map(([a, b]) => [b, a]));
  const 跳过 = files.filter((新名) => {
    const 旧名 = 原名.get(新名) ?? 新名;
    if (!旧文件.has(旧名)) return false;
    try {
      return 只换了路径(git("show", `${base}:${旧名}`), git("show", `HEAD:${新名}`), { 旧名, 新名, 旧文件, 新文件, 改名 });
    } catch (e) {
      console.error(`判不了，照跑：${新名}（${String(e.message ?? e).split("\n")[0]}）`);
      return false;
    }
  });
  const 不跑 = new Set(跳过);
  for (const f of files) if (!不跑.has(f)) console.log(f);
  console.error(`改过 ${files.length} 份，跳过 ${跳过.length} 份（只换了引用路径 / 注释 / 空行），照跑 ${files.length - 跳过.length} 份`);
  for (const f of 跳过) console.error(`  跳过 ${f}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
