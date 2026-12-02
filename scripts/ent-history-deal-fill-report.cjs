#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * 周报「历史成交补填金额」一节（E-699 第四节 3）：只读，列「数据来源 = 历史成交・无合同」且合同金额已填的单，谁填的、什么时候填的。
 * 同 lib/project/history-deal-fill.ts 的 读历史成交补填。只读库（readOnly），不写任何东西；只输出项目尾号 / 金额 / 币种 / 填写人 / 北京时间，不写客户名、项目名。
 * 用法：node --no-warnings scripts/ent-history-deal-fill-report.cjs <crm.db> [--起 YYYY-MM-DD]（北京日期，含当天；给了只列该日之后补填的留痕单，未留痕的单照列）
 * 留痕找不到的（经导入同步等别的入口填的）照列（带 --起 也照列）、填写人写「未留痕」，不会漏。
 */
"use strict";
const { DatabaseSync } = require("node:sqlite");
const fs = require("node:fs");

const argv = process.argv.slice(2);
const 取 = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const [库] = argv.filter((a, i) => !a.startsWith("--") && !(i > 0 && argv[i - 1] === "--起"));
if (!库 || !fs.existsSync(库)) { console.error("用法见文件头"); process.exit(2); }
const 起文 = 取("--起");
if (起文 != null && !/^\d{4}-\d{2}-\d{2}$/.test(起文)) { console.error("--起 要 YYYY-MM-DD"); process.exit(2); }
const 起 = 起文 ? Date.parse(起文 + "T00:00:00+08:00") : null;
const bj = (ms) => new Date(Number(ms) + 8 * 3600e3).toISOString().slice(0, 16).replace("T", " ");

const db = new DatabaseSync(库, { readOnly: true });
const 项目们 = db.prepare("select id, contractAmount, contractCurrency from Project where source = 'history-deal-no-contract' and contractAmount is not null and deletedAt is null order by id").all();
const 痕们 = db.prepare("select entityId, userName, at from AuditLog where entity = 'Project' and json_valid(detail) and json_extract(detail,'$.类') = '历史成交补填合同金额' order by at, id").all();
const 最后 = new Map(痕们.map((l) => [l.entityId, l]));
const 行们 = 项目们.map((p) => { const l = 最后.get(p.id); return { 尾: String(p.id).slice(-6), 金额: p.contractAmount, 币: p.contractCurrency ?? "", 人: l ? l.userName : "未留痕", 时: l ? Number(l.at) : null }; })
  .filter((r) => 起 == null || r.时 == null || r.时 >= 起);
console.log("## 历史成交补填金额");
console.log(`- 条件：数据来源 = 历史成交・无合同、合同金额已填${起文 ? `、${起文} 起补填（未留痕的照列）` : ""}；共 ${行们.length} 单（其中未留痕 ${行们.filter((r) => r.时 == null).length}）`);
if (行们.length) {
  console.log(["", "| 项目尾号 | 合同金额 | 币种 | 填写人 | 填写时间（北京） |", "|---|---|---|---|---|", ...行们.map((r) => `| ${r.尾} | ${r.金额} | ${r.币} | ${r.人} | ${r.时 == null ? "" : bj(r.时)} |`)].join("\n"));
}
