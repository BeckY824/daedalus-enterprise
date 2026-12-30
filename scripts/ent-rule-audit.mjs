/**
 * 解耦第 3 条（T-1688）：把 src 里每一处 有规矩("组") / 企业版() 归成四类并出数。只读，不写任何文件。
 * 用法：node scripts/ent-rule-audit.mjs [--list 甲|乙|丙|丁]
 *
 * 甲 本仓永远为真、去掉判断行为不变。依据：有规矩() 只回 企业版()（src/lib/house-rules.ts），
 *    企业版() 只认 CRM_ENTERPRISE=1（src/lib/enterprise/switch.ts），本仓只发企业版、部署都开（.github/workflows/ci.yml 头部 10-28 说明；
 *    scripts/ent-provision.ts 第 17 行）。单测默认也设为 1（vitest.config.ts）：直接引到这个文件且显式设假的用例另列出来。
 * 乙 同一个条件里还读开关，或「部署」组（各家不同），该走 能力()
 * 丙 财务 / 教练 / 看板 / 渠道 / 飞书组：问的是装没装包，该走已装清单（src/packs/installed.ts）
 * 丁 要人看：组名不是字面量、浏览器端文件、去掉后另一半条件会变成死代码（R() || x、!R() && x）
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const 根 = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const 定义文件 = new Set(["src/lib/enterprise/switch.ts", "src/lib/house-rules.ts"]);
const 包组 = new Set(["财务", "教练", "看板", "渠道", "飞书"]);
const 读开关 = /能力\(|新功能开着\(|开着\(|开关|规则\./;

export const 解析 = (文件, 字) => ts.createSourceFile(文件, 字, ts.ScriptTarget.Latest, true, /x$/.test(文件) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

export function 找调用(sf) {
  const 出 = [];
  const 走 = (n) => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && (n.expression.text === "有规矩" || n.expression.text === "企业版")) 出.push(n);
    ts.forEachChild(n, 走);
  };
  走(sf);
  return 出;
}

const 是与或 = (n) => ts.isBinaryExpression(n) && [ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken].includes(n.operatorToken.kind);
const 是非 = (n) => ts.isPrefixUnaryExpression(n) && n.operator === ts.SyntaxKind.ExclamationToken;

/** 这处调用所在的整个条件（往上穿过括号、!、&&、||） */
function 整个条件(n) {
  while (n.parent && (ts.isParenthesizedExpression(n.parent) || 是非(n.parent) || 是与或(n.parent))) n = n.parent;
  return n;
}

/** 去掉后会不会把别的条件变成死代码：R() || x、!R() && x（不论左右） */
function 会吞掉别的(call) {
  let n = call, 值 = true;
  while (n.parent && (ts.isParenthesizedExpression(n.parent) || 是非(n.parent) || 是与或(n.parent))) {
    const p = n.parent;
    if (是非(p)) 值 = !值;
    else if (是与或(p)) return (p.operatorToken.kind === ts.SyntaxKind.BarBarToken) === 值;
    n = p;
  }
  return false;
}

export function 归类(call, sf) {
  const 参 = call.arguments[0];
  const 组 = call.expression.text === "企业版" ? "企业版" : 参 && ts.isStringLiteral(参) ? 参.text : null;
  if (组 === null) return { 类: "丁", 组: "?", 因: "组名不是字面量" };
  if (包组.has(组)) return { 类: "丙", 组, 因: "包" };
  if (组 === "部署") return { 类: "乙", 组, 因: "各家不同" };
  if (读开关.test(整个条件(call).getText(sf))) return { 类: "乙", 组, 因: "条件里另读开关" };
  if (/^\s*["']use client["']/m.test(sf.text)) return { 类: "丁", 组, 因: "浏览器端文件" };
  if (会吞掉别的(call)) return { 类: "丁", 组, 因: "另一半条件会变死代码" };
  return { 类: "甲", 组, 因: "恒为真" };
}

/** 这份用例会不会让判断为假：显式设假 / 替身回假 / 替身回变量而变量被设成非真（默认是真，见 vitest.config.ts） */
export function 用例为假(字) {
  if (/stubEnv\(\s*["']CRM_ENTERPRISE["']\s*,\s*(?!\s|["']1["'])|delete process\.env\.CRM_ENTERPRISE|env\.CRM_ENTERPRISE\s*=\s*["']0?["']|(企业版|有规矩)\s*:\s*(vi\.fn\()?\([^)]*\)\s*=>\s*false/.test(字)) return "设成假";
  // 变量替身：() => mocks.企业版，别处 mocks.企业版 = false / 开，或初值 企业版: false
  for (const [, 名] of 字.matchAll(/(?:企业版|有规矩)\s*:\s*(?:vi\.fn\()?\([^)]*\)\s*=>\s*(?:[\p{L}\p{N}_$]+\.)*([\p{L}_$][\p{L}\p{N}_$]*)/gu)) {
    if (名 !== "true" && new RegExp(`(?<![\\p{L}\\p{N}_$])${名}\\s*(:\\s*false\\b|=(?![=>])(?!\\s*true\\b))`, "u").test(字)) return "设成假";
  }
  return null;
}

function 列文件(目录, 后缀) {
  const 出 = [];
  for (const e of fs.readdirSync(path.join(根, 目录), { withFileTypes: true })) {
    const p = `${目录}/${e.name}`;
    if (e.isDirectory()) {
      if (e.name !== "generated" && e.name !== "node_modules") 出.push(...列文件(p, 后缀));
    } else if (后缀.test(e.name)) 出.push(p);
  }
  return 出.sort();
}

export function 全部处() {
  const 处 = [];
  for (const f of 列文件("src", /\.tsx?$/)) {
    if (定义文件.has(f)) continue;
    const sf = 解析(f, fs.readFileSync(path.join(根, f), "utf8"));
    for (const c of 找调用(sf)) 处.push({ 文件: f, 行: sf.getLineAndCharacterOfPosition(c.getStart(sf)).line + 1, ...归类(c, sf) });
  }
  return 处;
}

/** 文件 → 直接引它、且跑在假值上的用例（不追间接引用） */
export function 假值用例(文件们) {
  const 用例 = 列文件("tests", /\.test\.ts$/)
    .map((f) => ({ f, 字: fs.readFileSync(path.join(根, f), "utf8") }))
    .map((t) => ({ ...t, 假: 用例为假(t.字) }))
    .filter((t) => t.假);
  return new Map(文件们.map((文件) => {
    const 模 = 文件.replace(/^src\//, "").replace(/(\/index)?\.tsx?$/, "");
    const re = new RegExp(`["'](@/|(\\.\\./)+src/)${模.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']`);
    return [文件, 用例.filter((t) => re.test(t.字)).map((t) => `${t.f}（${t.假}）`)];
  }));
}

function main() {
  const 处 = 全部处();
  const 要列 = process.argv[process.argv.indexOf("--list") + 1];
  if (process.argv.includes("--list")) {
    const 假 = 假值用例([...new Set(处.map((x) => x.文件))]);
    for (const x of 处.filter((x) => x.类 === 要列)) console.log(`${x.文件}:${x.行}\t${x.组}\t${x.因}\t假值用例 ${假.get(x.文件).length}`);
    return;
  }
  const 类们 = ["甲", "乙", "丙", "丁"];
  const 表 = new Map();
  for (const x of 处) {
    const 段 = x.文件.split("/");
    const 目 = 段.slice(0, Math.min(段.length - 1, 3)).join("/");
    const 行 = 表.get(目) ?? { 甲: 0, 乙: 0, 丙: 0, 丁: 0 };
    行[x.类]++;
    表.set(目, 行);
  }
  console.log(["目录", ...类们, "合计"].join("\t"));
  for (const [目, 行] of [...表].sort()) console.log([目, ...类们.map((k) => 行[k]), 类们.reduce((s, k) => s + 行[k], 0)].join("\t"));
  console.log(["合计", ...类们.map((k) => 处.filter((x) => x.类 === k).length), 处.length].join("\t"));
  console.log(`其中 企业版() 调用 ${处.filter((x) => x.组 === "企业版").length} 处`);
  const 甲文件 = [...new Set(处.filter((x) => x.类 === "甲").map((x) => x.文件))];
  const 假 = 假值用例(甲文件);
  console.log(`甲类中所在文件有假值用例直接引用的：${处.filter((x) => x.类 === "甲" && 假.get(x.文件).length).length} 处`);
  console.log(`其中用例显式设成假的文件：${甲文件.filter((f) => 假.get(f).some((t) => t.endsWith("（设成假）"))).map((f) => `\n  ${f} ← ${假.get(f).filter((t) => t.endsWith("（设成假）")).join(" ")}`).join("") || "无"}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
