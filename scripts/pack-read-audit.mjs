// 只读：数各包里直接查底座表的处数（解耦验收第 6 条，T-1704）。用语法树数，不连库。
// 用法：node scripts/pack-read-audit.mjs [--files] [--sites 包名]
import { readdirSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

export const 类 = ["客户", "联系人号码", "金额", "沟通原文", "人员", "项目", "附件", "包自己的表", "别的底座表"];

/** 哪张表算哪一类（按表分，不看选了哪几列）；没列的算「别的底座表」 */
const 表类 = {
  客户: ["customer", "customerExtra"],
  联系人号码: ["contact", "contactMethod", "contactCustomer", "projectContact", "unassignedContact"],
  金额: [
    "contract", "contractMoney", "contractWin", "opportunityMoney", "quote", "quoteLine", "entProjectContract", "entProjectPayment",
    "entProjectInvoice", "entProjectFinance", "entProjectFx", "entFxRate", "entPriceLog", "entRefund", "entPaymentStage", "entPaymentAlloc", "entCommission",
  ],
  沟通原文: ["followUp", "followUpSource", "followUpProject", "inboundCommunicationIngest", "entProjectNote"],
  人员: ["user", "entTenure"],
  项目: ["project", "projectNodeLog", "entBlocker", "entLeadVerify"],
  附件: ["attachment"],
};
const 方法 = new Set([
  "findMany", "findFirst", "findUnique", "findFirstOrThrow", "findUniqueOrThrow", "count", "groupBy", "aggregate",
  "updateManyAndReturn", "create", "createMany", "createManyAndReturn", "update", "updateMany", "upsert", "delete", "deleteMany",
]);
const 原始法 = new Set(["$queryRaw", "$queryRawUnsafe", "$executeRaw", "$executeRawUnsafe"]);

/** lib/pack-read 的读取口：经它读的不算直接查库（要从那里引来、参数是本文件所属的包） */
const 读取口 = new Set(["读客户", "读联系人号码", "读金额", "读沟通原文", "读人员", "读项目", "读附件"]);
/** 在传进来的库上读的那个口：三个参数写全、后面点的正是这一类的表，才算经读取口。名单同 lib/pack-read 的 事务类表 */
const 事务口 = "事务里读";
const 事务类表 = {
  客户: ["customer", "customerExtra"],
  人员: ["user", "entTenure", "entMember", "entDept"],
  项目: ["project", "projectMember", "projectNodeLog", "entBlocker", "entLeadVerify"],
  附件: ["attachment"],
  金额: ["entProjectContract"],
};
const 取客户端 = new Set(["包库", "包库不限范围", "整库", "整库不限范围", "包库带原始", "包库不限范围带原始", "db"]);
const 常见名 = ["prisma", "defaultClient", "tx", "db"];

const 是取属性 = (n) => ts.isPropertyAccessExpression(n) || ts.isElementAccessExpression(n);
/** 取的是哪个名字：.x 或 ["x"]；方括号里是变量的回 null */
const 取名 = (n) => ts.isPropertyAccessExpression(n) ? n.name.text : ts.isStringLiteralLike(n.argumentExpression) ? n.argumentExpression.text : null;
const 是包皮 = (n) => ts.isParenthesizedExpression(n) || ts.isNonNullExpression(n) || ts.isAsExpression(n) || ts.isSatisfiesExpression(n);
const 剥 = (n) => { while (n && (是包皮(n) || ts.isAwaitExpression(n))) n = n.expression; return n; };

/** 这个文件里哪些名字拿着数据库客户端（按名字认，不分作用域） */
function 客户端们(源) {
  const 名 = new Set(常见名);
  const 是 = (e) => {
    e = 剥(e);
    if (!e) return false;
    if (ts.isIdentifier(e)) return 名.has(e.text);
    if (ts.isCallExpression(e)) return ts.isIdentifier(e.expression) && 取客户端.has(e.expression.text);
    if (ts.isConditionalExpression(e)) return 是(e.whenTrue) || 是(e.whenFalse);
    return ts.isBinaryExpression(e) && (是(e.left) || 是(e.right));
  };
  走(源, (n) => {
    if (ts.isImportSpecifier(n) && n.parent.parent.parent.moduleSpecifier.text === "@/lib/prisma") 名.add(n.name.text);
    if ((ts.isVariableDeclaration(n) || ts.isParameter(n)) && ts.isIdentifier(n.name)) {
      if (是(n.initializer) || /TransactionClient|PrismaClient|包库型/.test(n.type?.getText(源) ?? "")) 名.add(n.name.text);
    }
    if (ts.isCallExpression(n) && 是取属性(n.expression) && 取名(n.expression) === "$transaction") {
      const p = n.arguments[0]?.parameters?.[0]?.name;
      if (p && ts.isIdentifier(p)) 名.add(p.text);
    }
  });
  return 是;
}

/** 从 lib/pack-read 引进来的读取口：本文件里叫的名字 → 原名 */
function 引来的读取口(源) {
  const 出 = new Map();
  走(源, (n) => {
    if (ts.isImportSpecifier(n) && n.parent.parent.parent.moduleSpecifier.text === "@/lib/pack-read") {
      const 原名 = (n.propertyName ?? n.name).text;
      if (读取口.has(原名) || 原名 === 事务口) 出.set(n.name.text, 原名);
    }
  });
  return 出;
}

const 小写头 = (s) => s[0].toLowerCase() + s.slice(1);
const 解析 = (文件, 正文) => ts.createSourceFile(文件, 正文, ts.ScriptTarget.Latest, true);
const 走 = (节点, 看) => { 看(节点); ts.forEachChild(节点, (子) => 走(子, 看)); };

/**
 * 一个源文件里查库的每一处：{ 表, 法, 行 }。原始 SQL 按语句里出现的表名记，认不出表的记「(原始)」。
 * 「某某.表.方法()」不管某某是什么都记；从客户端上取了表却不当场调方法（存变量、解构、传出去、变量下标）的记「(取表)」。
 * 包 = 本文件所属的包：读取口报别的包名照记。经包目录以外的文件转一手的数不到。
 */
export function 查库处(文件, 正文, 模型, 包) {
  const 源 = 解析(文件, 正文);
  const 表名 = new Set(模型.map(小写头));
  const 是客户端 = 客户端们(源);
  const 口 = 引来的读取口(源);
  const 经读取口 = (取表) => {
    const e = 剥(取表.expression);
    if (!e || !ts.isCallExpression(e) || !ts.isIdentifier(e.expression) || !口.has(e.expression.text)) return false;
    const [参, 类参] = e.arguments;
    if (口.get(e.expression.text) === 事务口) {
      // 一整句才算：表属于写明的那一类，并且当场调读法
      if (e.arguments.length !== 3 || !ts.isStringLiteralLike(类参) || !Object.hasOwn(事务类表, 类参.text)) return false;
      if (!事务类表[类参.text].includes(取名(取表))) return false;
      if (!当场调(取表)?.match(/^(find|count$|groupBy$|aggregate$)/)) return false;
    }
    return !包 || (!!参 && ts.isStringLiteralLike(参) && 参.text === 包);
  };
  const 处 = [];
  const 记 = (节点, 表, 法) => 处.push({ 表, 法, 行: 源.getLineAndCharacterOfPosition(节点.getStart(源)).line + 1 });
  /** 取出表之后有没有当场调查库方法：是就回方法名 */
  const 当场调 = (n) => {
    let p = n.parent;
    while (是包皮(p)) { n = p; p = p.parent; }
    if (!是取属性(p) || p.expression !== n || !方法.has(取名(p))) return null;
    let q = p, r = p.parent;
    while (是包皮(r)) { q = r; r = r.parent; }
    return ts.isCallExpression(r) && r.expression === q ? 取名(p) : null;
  };
  走(源, (n) => {
    // 原始语句：调用式和模板字符串式都认
    const 头 = 剥(ts.isCallExpression(n) ? n.expression : ts.isTaggedTemplateExpression(n) ? n.tag : null);
    if (头 && 是取属性(头) && 原始法.has(取名(头))) {
      const 话 = n.getText(源);
      const 中 = 模型.filter((m) => new RegExp(String.raw`\b(FROM|JOIN|INTO|UPDATE)\s+["'\x60\\]*${m}\b`, "i").test(话));
      if (中.length) for (const m of 中) 记(n, 小写头(m), 取名(头));
      else 记(n, "(原始)", 取名(头));
      return;
    }
    if (是取属性(n) && !经读取口(n)) {
      const 表 = 取名(n);
      if (表 === null) { if (是客户端(n.expression)) 记(n, "(取表)", "变量下标"); return; }
      if (!表名.has(表)) return;
      const 法 = 当场调(n);
      if (法) 记(n, 表, 法);
      else if (是客户端(n.expression)) 记(n, 表, "(取表)");
    }
    // const { customer } = prisma、$transaction(({ customer }) => …)
    const 参 = ts.isParameter(n) && ts.isCallExpression(n.parent.parent) && 是取属性(n.parent.parent.expression) && 取名(n.parent.parent.expression) === "$transaction";
    if ((参 || (ts.isVariableDeclaration(n) && 是客户端(n.initializer))) && ts.isObjectBindingPattern(n.name)) {
      for (const e of n.name.elements) {
        const 键 = (e.propertyName ?? e.name).getText(源).replace(/["']/g, "");
        if (表名.has(键)) 记(e, 键, "(取表)");
      }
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
      .flatMap((p) => 查库处(p, 读(`src/${p}`), 模型, 包).map((x) => ({ 文件: p, ...x, 类: 归类(x.表, 自己[包] ?? []) }))),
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
