#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * 金额第一刀（1212A-67B）：业绩报表 / 首页 AI「签约金额」换成看板同一取法前后的差额，只读。
 * 两处是同一个取数（lib/agent/report-run.ts 企业版按项目：contract_amount）：这一段里「商机 → 订单」的项目，一个项目只数一次、
 * 按第一次进订单的月份落段，现在结局是「异常状态」的、历史分析回填的不算（期间口径不改，只换金额）。
 *   改前 = 项目的预计成交金额 amount（项目币种）
 *   改后 = （现在仍是订单阶段才认下面三支，已退回商机 / 线索的只剩预计）结算已确认且结算金额非空 → 结算金额（结算币种空退项目币种）；否则合同金额非空 → 合同金额（合同币种空退项目币种）；否则预计成交金额。
 *          「历史成交・无合同」且没有已确认结算的单记 0（同看板合计金额）
 * 用法：node --no-warnings scripts/ent-settle-diff.cjs <crm.db> [--起 YYYY-MM-DD] [--止 YYYY-MM-DD]
 *   只读库（readOnly），不写任何东西、不连网。--起 / --止 是北京日期，[起, 止) 半开；不给 = 不限。带区间时先按区间滤进订单的日志、再一个项目取区间内第一次进订单（和 report-run.ts 一致）。
 *   不看「今天」：区间只认你给的参数。「财务管理」开关开没开不影响本脚本（它同时算两套，给上线前报差额用）。
 * 输出（只出合计和条数，不出项目名 / 客户名 / 负责人名）：
 *   一、分线 × 币种：条数、改前合计、改后合计、差额、有变化的条数
 *   二、分月（北京）× 币种：同上
 *   三、分状态（项目现在的阶段 / 结局）× 币种：同上
 *   四、改后取自哪一支（结算 / 合同 / 预计 / 无合同记 0）的条数
 * 先在测试库跑通；正式库副本由总控另跑，开发不跑。
 */
"use strict";
const { DatabaseSync } = require("node:sqlite");
const fs = require("node:fs");

const argv = process.argv.slice(2);
const 取 = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const [库] = argv.filter((a, i) => !a.startsWith("--") && !(i > 0 && (argv[i - 1] === "--起" || argv[i - 1] === "--止")));
if (!库 || !fs.existsSync(库)) { console.error("用法见文件头"); process.exit(2); }
const 日期 = /^\d{4}-\d{2}-\d{2}$/;
const 起文 = 取("--起"), 止文 = 取("--止");
if ((起文 != null && !日期.test(起文)) || (止文 != null && !日期.test(止文))) { console.error("--起 / --止 要 YYYY-MM-DD"); process.exit(2); }
const 起 = 起文 ? Date.parse(起文 + "T00:00:00+08:00") : null;
const 止 = 止文 ? Date.parse(止文 + "T00:00:00+08:00") : null;
const 月 = (ms) => new Date(Number(ms) + 8 * 3600e3).toISOString().slice(0, 7);

const db = new DatabaseSync(库, { readOnly: true });
const 列们 = new Set(db.prepare('PRAGMA table_info("Project")').all().map((c) => c.name));
const 有结算列 = ["settleAmount", "settleCurrency", "settleStatus"].every((c) => 列们.has(c));
const 结算选 = 有结算列 ? "p.settleAmount, p.settleCurrency, p.settleStatus" : "NULL as settleAmount, NULL as settleCurrency, NULL as settleStatus";
const 日志们 = db.prepare(
  `select l.projectId, l.at, ${结算选}, p.amount, p.currency, p.contractAmount, p.contractCurrency, p.source, p.phase, p.result, p.bizLine
   from ProjectNodeLog l join Project p on p.id = l.projectId
   where l.kind = 'node' and l.fromPhase = '商机' and l.toPhase = '订单' and l.userId <> 'history-analysis'
     and (p.source is null or p.source <> 'history-analysis') and p.deletedAt is null
   order by l.at asc`
).all();
const 见过 = new Set();
const 行们 = [];
for (const l of 日志们) {
  // 先按区间滤日志、再一个项目取这一段里第一次进订单（和 report-run.ts 一致：区间进日志的 where，每项目取第一次）；
  // 不能先取全局第一次再滤区间——早先进过订单、区间内又进一次的项目，报表按区间内那次落段，脚本会漏
  if (起 != null && Number(l.at) < 起) continue;
  if (止 != null && Number(l.at) >= 止) continue;
  if (见过.has(l.projectId)) continue;
  见过.add(l.projectId);
  if (l.result === "异常状态") continue;
  行们.push(l);
}
const 后 = (p) => {
  // 结算 / 合同 / 无合同记 0 都只在「现在仍是订单阶段」才认（同 订单展示金额含来源：退回商机 / 线索的项目只剩预计成交金额）
  if (p.phase === "订单") {
    if (p.settleStatus === "已确认" && p.settleAmount != null) return { 数: p.settleAmount, 币: p.settleCurrency || p.currency, 支: "结算" };
    if (p.source === "history-deal-no-contract" && p.contractAmount == null) return { 数: 0, 币: p.currency, 支: "无合同记0" };
    if (p.contractAmount != null) return { 数: p.contractAmount, 币: p.contractCurrency || p.currency, 支: "合同" };
  }
  return { 数: p.amount, 币: p.currency, 支: "预计" };
};
const 状态 = (p) => `${p.phase}${p.result ? "·" + p.result : ""}`;
const 两位 = (n) => Math.round(n * 100) / 100;
function 汇(键) {
  const m = new Map();
  for (const p of 行们) {
    const a = 后(p);
    // 改前按项目币种、改后按展示币种：币种变了就拆成「改前币种 → 改后币种」两条记，各自记进自己的币种行
    const 记 = (币, 前, 后数, 变) => {
      const k = `${键(p)}|${币}`;
      const g = m.get(k) ?? { 键: 键(p), 币, 条: 0, 前: 0, 后: 0, 变: 0 };
      g.条 += 前 === null ? 0 : 1; g.前 += 前 ?? 0; g.后 += 后数 ?? 0; g.变 += 变 ? 1 : 0;
      m.set(k, g);
    };
    const 变了 = a.币 !== p.currency || a.数 !== p.amount;
    if (a.币 === p.currency) 记(p.currency, p.amount, a.数, 变了);
    else { 记(p.currency, p.amount, 0, 变了); 记(a.币, null, a.数, 变了); }
  }
  return [...m.values()].sort((x, y) => (x.键 + x.币).localeCompare(y.键 + y.币));
}
const 表 = (标题, 键) => {
  console.log(`\n## ${标题}`);
  console.log("| 分组 | 币种 | 条数 | 改前合计 | 改后合计 | 差额 | 有变化条数 |\n|---|---|---|---|---|---|---|");
  for (const g of 汇(键)) console.log(`| ${g.键} | ${g.币} | ${g.条} | ${两位(g.前)} | ${两位(g.后)} | ${两位(g.后 - g.前)} | ${g.变} |`);
};
console.log(`# 业绩报表 / 首页 AI 签约金额：改前 vs 改后（只读；${行们.length} 个项目；区间 ${起文 ?? "不限"} 至 ${止文 ?? "不限"}（止不含））`);
if (!有结算列) console.log("- 注意：库里还没有结算列（迁移没跑），改后按合同 → 预计算");
表("一、分线（项目业务线）", (p) => p.bizLine || "未填");
表("二、分月（北京，按第一次进订单）", (p) => 月(p.at));
表("三、分状态（项目现在）", 状态);
const 支数 = new Map();
for (const p of 行们) { const s = 后(p).支; 支数.set(s, (支数.get(s) ?? 0) + 1); }
console.log("\n## 四、改后取自哪一支（条数）");
for (const [s, n] of [...支数.entries()].sort()) console.log(`- ${s}：${n}`);
