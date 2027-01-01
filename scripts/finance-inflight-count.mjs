/**
 * 财务板块打开前数在途件数（T-1056，定稿三）。**只读**，库一个字都不改；只打印各节点件数，不打印任何名字。服务方脚本，不属于上线代码。
 *
 *   node --no-warnings scripts/finance-inflight-count.mjs <crm.db>
 *
 * 在途 = 没删、没在公海、没结局的项目。退出码：0 好 / 2 用法错。
 */
import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { 待核取消SQL, 挑待核取消 } from "../src/packs/finance/lib/board/cancel-rule.mjs";
import { 平台待核取消SQL, 平台待确认退货SQL } from "../src/packs/finance/lib/board/platform-rule.mjs";

// 节点和改名同 src/lib/project-core/stage-dict.ts 企业版字典（tests/ent-finance-ui-settings.test.ts 有旧名用例）
const 节点们 = {
  线索: ["潜客培育", "线索验证", "线索推进"],
  商机: ["痛点挖掘", "方案敲定", "成交推进", "合同审批", "签订合同", "首款到账"],
  订单: ["生产备货", "物流运输", "安装实施", "交付验收", "尾款结算"],
};
const 旧名 = { 明确需求: "痛点挖掘", 共识方案: "方案敲定", 方案确认: "方案敲定", 签约审批: "合同审批", 首款支付: "首款到账", 验收交付: "交付验收", 成功交付: "交付结清" };

const [库, ...多] = process.argv.slice(2);
if (!库 || 多.length || !existsSync(库)) {
  console.error("用法：node --no-warnings scripts/finance-inflight-count.mjs <crm.db>（库文件要存在）");
  process.exit(2);
}
const db = new DatabaseSync(库, { readOnly: true });
const 行们 = db.prepare(`SELECT "phase", "node", "acceptancePassed" AS 验, COUNT(*) AS n FROM "Project"
  WHERE "deletedAt" IS NULL AND "pooledAt" IS NULL AND ("result" IS NULL OR "result" = '') GROUP BY "phase", "node", "acceptancePassed"`).all();
// 同一个判定（cancel-rule.mjs）：只算打开之后取消的，没打开过就是 0；回收站里的不算
const 启用行 = db.prepare(`SELECT "value" FROM "Setting" WHERE "key" = 'enterprise.finance_board_since'`).get();
let 启用 = null;
try { 启用 = 启用行 ? JSON.parse(String(启用行.value)) : null; } catch { /* 认不出当没记过 */ }
const 待核取消 = 挑待核取消(db.prepare(待核取消SQL).all(), 启用).filter((r) => r.deletedAt == null).length;
const 平台取消件 = db.prepare(平台待核取消SQL).all().length;
const 平台退货件 = db.prepare(平台待确认退货SQL).all().length;
db.close();

const 数 = new Map();
let 合计 = 0, 已验收 = 0, 其他 = 0;
for (const r of 行们) {
  const 节 = 旧名[r.node] ?? r.node, n = Number(r.n);
  合计 += n;
  if (r.phase === "订单" && r.验) 已验收 += n;
  if (节点们[r.phase]?.includes(节)) 数.set(`${r.phase} · ${节}`, (数.get(`${r.phase} · ${节}`) ?? 0) + n);
  else 其他 += n;
}
for (const [阶段, 节们] of Object.entries(节点们)) for (const 节 of 节们) console.log(`${阶段} · ${节}：${数.get(`${阶段} · ${节}`) ?? 0}`);
if (其他) console.log(`节点对不上：${其他}`);
console.log(`已验收还没交付结清：${已验收}`);
console.log(`合计在途：${合计}`);
console.log(`待确认的订单取消：${待核取消 + 平台取消件}`);
console.log(`待确认的平台退货：${平台退货件}`);
