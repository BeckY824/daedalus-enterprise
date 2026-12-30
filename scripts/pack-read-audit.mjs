// 只读：数各包里直接查底座表的处数（解耦验收第 6 条，T-1704）。用语法树数，不连库。
// 用法：node scripts/pack-read-audit.mjs [--files] [--sites 包名]
import { readdirSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

export const 类 = ["客户", "联系人号码", "金额", "沟通原文", "包自己的表", "别的底座表"];

/** 哪张表算哪一类（按表分，不看选了哪几列）；没列的算「别的底座表」 */
const 表类 = {
  客户: ["customer", "customerExtra"],
  联系人号码: ["contact", "contactMethod", "contactCustomer", "projectContact", "unassignedContact"],
  金额: [
    "contract", "contractMoney", "contractWin", "opportunityMoney", "quote", "quoteLine", "entProjectContract", "entProjectPayment",
    "entProjectInvoice", "entProjectFinance", "entProjectFx", "entFxRate", "entPriceLog", "entRefund", "entPaymentStage", "entPaymentAlloc", "entCommission",
  ],
  沟通原文: ["followUp", "followUpSource", "followUpProject", "inboundCommunicationIngest", "entProjectNote"],
};
const 方法 = new Set([
  "findMany", "findFirst", "findUnique", "findFirstOrThrow", "findUniqueOrThrow", "count", "groupBy", "aggregate",
  "create", "createMany", "createManyAndReturn", "update", "updateMany", "upsert", "delete", "deleteMany",
]);
const 原始法 = new Set(["$queryRaw", "$queryRawUnsafe", "$executeRaw", "$executeRawUnsafe"]);

/** lib/pack-read 的读取口：经它读的不算直接查库 */
const 读取口 = new Set(["读客户", "读联系人号码", "读金额", "读沟通原文"]);
const 经读取口 = (节点) => ts.isCallExpression(节点) && ts.isIdentifier(节点.expression) && 读取口.has(节点.expression.text);

const 小写头 = (s) => s[0].toLowerCase() + s.slice(1);
const 解析 = (文件, 正文) => ts.createSourceFile(文件, 正文, ts.ScriptTarget.Latest, true);
const 走 = (节点, 看) => { 看(节点); ts.forEachChild(节点, (子) => 走(子, 看)); };

/** 一个源文件里查库的每一处：{ 表, 法, 行 }。原始 SQL 按语句里出现的表名记，认不出表的记「(原始)」 */
export function 查库处(文件, 正文, 模型) {
  const 源 = 解析(文件, 正文);
  const 表名 = new Set(模型.map(小写头));
  const 处 = [];
  const 记 = (节点, 表, 法) => 处.push({ 表, 法, 行: 源.getLineAndCharacterOfPosition(节点.getStart(源)).line + 1 });
  走(源, (n) => {
    // 原始语句：调用式和模板字符串式都认
    const 头 = ts.isCallExpression(n) ? n.expression : ts.isTaggedTemplateExpression(n) ? n.tag : null;
    if (!头 || !ts.isPropertyAccessExpression(头)) return;
    const 法 = 头.name.text;
    if (原始法.has(法)) {
      const 话 = n.getText(源);
      const 中 = 模型.filter((m) => new RegExp(String.raw`\b(FROM|JOIN|INTO|UPDATE)\s+["'\x60\\]*${m}\b`, "i").test(话));
      if (中.length) for (const m of 中) 记(n, 小写头(m), 法);
      else 记(n, "(原始)", 法);
    } else if (方法.has(法) && ts.isPropertyAccessExpression(头.expression) && 表名.has(头.expression.name.text) && !经读取口(头.expression.expression)) {
      记(n, 头.expression.name.text, 法);
    }
  });
  return 处;
}

/** 从 src/lib/pack-tables.ts 读各包「自己的」表 */
function 自己的表(正文) {
  const 出 = {};
  走(解析("pack-tables.ts", 正文), (n) => {
    if (!ts.isVariableDeclaration(n) || n.name.getText() !== "包表") return;
    let v = n.initializer;
    while (v && (ts.isSatisfiesExpression(v) || ts.isAsExpression(v))) v = v.expression;
    for (const 包 of v.properties) {
      const 项 = 包.initializer.properties.find((p) => p.name.getText() === "自己的");
      出[包.name.getText()] = 项.initializer.elements.map((e) => e.text);
    }
  });
  return 出;
}

export function 归类(表, 包的自己表) {
  if (包的自己表.includes(表)) return "包自己的表";
  return Object.keys(表类).find((k) => 表类[k].includes(表)) ?? "别的底座表";
}

/** 全仓数一遍：{ 包: [{ 文件, 行, 表, 法, 类 }] }，按文件、行排好序。哪些文件属于哪个包看 tests/pack-map.json */
export function 数全仓(根 = process.cwd()) {
  const 读 = (p) => readFileSync(path.join(根, p), "utf8");
  const 归属 = JSON.parse(读("tests/pack-map.json")).包;
  const 模型 = [...读("prisma/schema.prisma").matchAll(/^model (\w+)/gm)].map((m) => m[1]);
  const 自己 = 自己的表(读("src/lib/pack-tables.ts"));
  const 文件们 = readdirSync(path.join(根, "src"), { recursive: true, encoding: "utf8" })
    .map((p) => p.split(path.sep).join("/"))
    .filter((p) => /\.tsx?$/.test(p) && !p.startsWith("generated/") && !/\.test\.tsx?$/.test(p))
    .sort();
  return Object.fromEntries(Object.entries(归属).map(([包, { 匹配, 除外 = [] }]) => [
    包,
    文件们
      .filter((p) => 匹配.some((m) => p.startsWith(m)) && !除外.some((m) => p.startsWith(m)))
      .flatMap((p) => 查库处(p, 读(`src/${p}`), 模型).map((x) => ({ 文件: p, ...x, 类: 归类(x.表, 自己[包] ?? []) }))),
  ]));
}

/** 守门用：文件 → 查底座表的处数（自己的表不算） */
export function 底座处数(全) {
  const 出 = {};
  for (const 们 of Object.values(全)) for (const x of 们) if (x.类 !== "包自己的表") 出[x.文件] = (出[x.文件] ?? 0) + 1;
  return Object.fromEntries(Object.entries(出).sort(([a], [b]) => (a < b ? -1 : 1)));
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const 全 = 数全仓();
  console.log(["包", ...类, "底座表合计", "文件数"].join("\t"));
  for (const [包, 们] of Object.entries(全)) {
    const 底 = 们.filter((x) => x.类 !== "包自己的表");
    console.log([包, ...类.map((k) => 们.filter((x) => x.类 === k).length), 底.length, new Set(底.map((x) => x.文件)).size].join("\t"));
  }
  if (process.argv.includes("--files")) console.log(JSON.stringify(底座处数(全), null, 1));
  const i = process.argv.indexOf("--sites");
  if (i > 0) for (const x of 全[process.argv[i + 1]] ?? []) if (x.类 !== "包自己的表") console.log([x.类, `${x.文件}:${x.行}`, x.表, x.法].join("\t"));
}
