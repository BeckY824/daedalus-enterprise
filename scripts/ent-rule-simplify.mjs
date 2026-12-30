/**
 * 把甲类（恒为真，见 ent-rule-audit.mjs）的判断化简掉。会写文件。
 * 用法：node scripts/ent-rule-simplify.mjs <文件…>（只收 src/ 下的；权限组不动）
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { 解析, 找调用, 归类, 定义文件 } from "./ent-rule-audit.mjs";

const 不动的组 = new Set(["权限", "财务"]);
const 与 = ts.SyntaxKind.AmpersandAmpersandToken;
const 或 = ts.SyntaxKind.BarBarToken;

/** 值只当真假用的位置 */
function 只看真假(n) {
  const p = n.parent;
  if (ts.isIfStatement(p) || ts.isWhileStatement(p)) return p.expression === n;
  if (ts.isConditionalExpression(p)) return p.condition === n;
  if (ts.isPrefixUnaryExpression(p)) return p.operator === ts.SyntaxKind.ExclamationToken;
  if (ts.isParenthesizedExpression(p)) return 只看真假(p);
  if (ts.isBinaryExpression(p) && (p.operatorToken.kind === 与 || p.operatorToken.kind === 或)) return 只看真假(p);
  return false;
}

/** 一处调用 → 一次替换 {起, 止, 文}；不好化简的返回 null，留给人 */
function 改法(call, sf) {
  let n = call, 值 = true;
  for (;;) {
    const p = n.parent;
    if (ts.isParenthesizedExpression(p)) n = p;
    else if (ts.isPrefixUnaryExpression(p) && p.operator === ts.SyntaxKind.ExclamationToken) { n = p; 值 = !值; }
    else break;
  }
  const p = n.parent;
  const 整 = (node, 文) => ({ 起: node.getStart(sf), 止: node.end, 文 });
  if (ts.isBinaryExpression(p) && (p.operatorToken.kind === 与 || p.operatorToken.kind === 或)) {
    // true && x、false || x 就是 x；反过来两种会吞掉 x，归类时已归丁
    if ((p.operatorToken.kind === 与) !== 值) return null;
    if (p.left === n) return 整(p, p.right.getText(sf));
    // x && true：值要当真假用才能省成 x
    return 只看真假(p) ? 整(p, p.left.getText(sf)) : null;
  }
  if (ts.isConditionalExpression(p) && p.condition === n) return 整(p, (值 ? p.whenTrue : p.whenFalse).getText(sf));
  if (ts.isIfStatement(p) && p.expression === n) {
    const 留 = 值 ? p.thenStatement : p.elseStatement;
    if (!ts.isBlock(p.parent) && !ts.isSourceFile(p.parent)) return null;
    if (!留) {
      // 整句删掉：连同自己那几行一起
      const 头 = sf.text.lastIndexOf("\n", p.getStart(sf)) + 1;
      const 独占 = sf.text.slice(头, p.getStart(sf)).trim() === "";
      const 尾 = /^[ \t]*(\/\/[^\n]*)?\r?\n/.exec(sf.text.slice(p.end));
      return 独占 && 尾 ? { 起: 头, 止: p.end + 尾[0].length, 文: "" } : 整(p, "");
    }
    // 里面声明了名字的保留花括号，免得和外层重名
    const 有声明 = ts.isBlock(留) && 留.statements.some((s) => ts.isVariableStatement(s) || ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s));
    if (!ts.isBlock(留) || 有声明) return 整(p, 留.getText(sf));
    return 整(p, 留.statements.map((s) => s.getText(sf)).join(`\n${" ".repeat(sf.getLineAndCharacterOfPosition(p.getStart(sf)).character)}`));
  }
  return 整(n, String(值));
}

/** 返回 { 字, 处 }：化简后的源码和消掉的处数 */
export function 化简(文件, 字) {
  let 处 = 0;
  // 定义文件里的 企业版() 就是开关本身，化掉全站插口失效
  if ([...定义文件].some((d) => `/${path.resolve(文件).replaceAll("\\", "/")}`.endsWith(`/${d}`))) return { 字, 处 };
  for (;;) {
    const sf = 解析(文件, 字);
    let 改 = null;
    for (const c of 找调用(sf)) {
      const k = 归类(c, sf);
      if (k.类 === "甲" && !不动的组.has(k.组) && (改 = 改法(c, sf))) break;
    }
    if (!改) break;
    字 = 字.slice(0, 改.起) + 改.文 + 字.slice(改.止);
    处++;
  }
  if (处 && !找调用(解析(文件, 字)).some((c) => c.expression.text === "有规矩")) {
    字 = 字.replace(/^import \{ 有规矩 \} from "@\/lib\/house-rules";\r?\n/m, "");
  }
  return { 字, 处 };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let 共 = 0;
  for (const f of process.argv.slice(2)) {
    const r = 化简(f, fs.readFileSync(f, "utf8"));
    if (r.处) fs.writeFileSync(f, r.字);
    console.log(`${f}\t${r.处}`);
    共 += r.处;
  }
  console.log(`合计 ${共}`);
}
