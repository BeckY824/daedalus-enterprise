#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * 周报「历史成交补填金额」一节（E-699 第四节 3）：只读，列「数据来源 = 历史成交・无合同」且合同金额已填的单，谁填的、什么时候填的。
 * 同 lib/project/history-deal-fill.ts 的 读历史成交补填。只读库（readOnly），不写任何东西；输出项目名、客户编号、金额、币种、填写人、北京时间、项目尾号，不写客户名（项目名可能含客户名，周报只发 Even）、项目名。
 * 用法：node --no-warnings scripts/ent-history-deal-fill-report.cjs <crm.db> [--本周 | --起 YYYY-MM-DD [--止 YYYY-MM-DD]] [--不报金额]
 *   --本周：北京周一 00:00 起、下周一 00:00 止（不含）；--起 / --止 是北京日期，[起, 止) 半开（止不给 = 不限）。
 *   只列区间内补填的留痕单；留痕找不到的（经导入同步等别的入口填的）照列（带区间也照列）、填写人写「未留痕」，不会漏。
 *   --不报金额：金额冻结期间用，金额、币种两列写「冻结」、不出数字（口径总表里没查到金额冻结的条文，由总控定开不开，见交回）。
 * 输出项目名、客户编号（NO.xxxxx）、填写人、北京时间、金额、币种、项目尾号；不写客户名。
 */
"use strict";
const { DatabaseSync } = require("node:sqlite");
const fs = require("node:fs");

const argv = process.argv.slice(2);
const 取 = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const 带值 = new Set(["--起", "--止"]);
const [库] = argv.filter((a, i) => !a.startsWith("--") && !(i > 0 && 带值.has(argv[i - 1])));
if (!库 || !fs.existsSync(库)) { console.error("用法见文件头"); process.exit(2); }
const 日期 = /^\d{4}-\d{2}-\d{2}$/;
const 本周 = argv.includes("--本周");
const 隐金额 = argv.includes("--不报金额");
let 起文 = 取("--起"), 止文 = 取("--止");
if ((起文 != null && !日期.test(起文)) || (止文 != null && !日期.test(止文))) { console.error("--起 / --止 要 YYYY-MM-DD"); process.exit(2); }
if (本周 && (起文 || 止文)) { console.error("--本周 不和 --起 / --止 同用"); process.exit(2); }
const bj = (ms) => new Date(Number(ms) + 8 * 3600e3).toISOString().slice(0, 16).replace("T", " ");
let 起 = 起文 ? Date.parse(起文 + "T00:00:00+08:00") : null;
let 止 = 止文 ? Date.parse(止文 + "T00:00:00+08:00") : null;
if (本周) {
  const 北京 = new Date(Date.now() + 8 * 3600e3);
  const 零点 = Date.UTC(北京.getUTCFullYear(), 北京.getUTCMonth(), 北京.getUTCDate() - ((北京.getUTCDay() + 6) % 7)) - 8 * 3600e3;
  起 = 零点; 止 = 零点 + 7 * 86400e3;
}
const 区间文 = 起 == null && 止 == null ? "" : `、补填时间在 ${起 == null ? "不限" : bj(起)} 起、${止 == null ? "不限" : bj(止)} 止（北京，止不含；未留痕的照列）`;
const 编号 = (n) => (Number.isInteger(n) && n > 0 ? "NO." + String(n).padStart(5, "0") : "—");

const db = new DatabaseSync(库, { readOnly: true });
const 项目们 = db.prepare("select p.id, p.name, p.contractAmount, p.contractCurrency, c.customerNo from Project p left join Customer c on c.id = p.customerId where p.source = 'history-deal-no-contract' and p.contractAmount is not null and p.deletedAt is null order by p.id").all();
const 痕们 = db.prepare("select entityId, userName, at from AuditLog where entity = 'Project' and json_valid(detail) and json_extract(detail,'$.类') = '历史成交补填合同金额' order by at, id").all();
const 最后 = new Map(痕们.map((l) => [l.entityId, l]));
const 行们 = 项目们.map((p) => { const l = 最后.get(p.id); return { 尾: String(p.id).slice(-6), 名: p.name, 号: 编号(p.customerNo), 金额: p.contractAmount, 币: p.contractCurrency ?? "", 人: l ? l.userName : "未留痕", 时: l ? Number(l.at) : null }; })
  .filter((r) => r.时 == null || ((起 == null || r.时 >= 起) && (止 == null || r.时 < 止)));
const 名 = (t) => String(t).replace(/\|/g, "/").replace(/\s+/g, " ");
console.log("## 历史成交补填金额");
console.log(`- 条件：数据来源 = 历史成交・无合同、合同金额已填${区间文}；共 ${行们.length} 单（其中未留痕 ${行们.filter((r) => r.时 == null).length}）${隐金额 ? "；金额冻结期间，金额不报" : ""}`);
if (行们.length) {
  console.log(["", "| 项目 | 客户编号 | 填写人 | 填写时间（北京） | 合同金额 | 币种 | 项目尾号 |", "|---|---|---|---|---|---|---|", ...行们.map((r) => `| ${名(r.名)} | ${r.号} | ${名(r.人)} | ${r.时 == null ? "" : bj(r.时)} | ${隐金额 ? "冻结" : r.金额} | ${隐金额 ? "冻结" : r.币} | ${r.尾} |`)].join("\n"));
}
