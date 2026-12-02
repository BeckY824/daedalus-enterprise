/**
 * 有效沟通二期启用时刻预写（P-沟通-16，E-562）：往 Setting 写 entMeaninglessP2StartAt = 当下时刻（ISO）。一次性上线步骤。
 *
 * 为什么要预写：服务端读路径不再写库，库里没有这个键 = 二期未启用（凑字 / 敷衍短句 / 24 小时重复 都不生效，也不记「未计入」标记）。
 * 部署完新代码后跑这个脚本，那一刻起写入的沟通才按二期判；之前写入的沟通永远照一期口径（统计「无效」、列表「未计入」都只覆盖启用后写入的）。
 *
 * 用法（代码副本根目录；3703 副本和 c2 同一个脚本，c2 写入仍按客户「先报再写」）：
 *   npx tsx scripts/ent-meaningless-p2-start.ts <crm.db>            已有启用时刻就不动（幂等），只打印现值
 *   npx tsx scripts/ent-meaningless-p2-start.ts <crm.db> --force    覆盖成当下时刻（重来一遍才用；会改变「启用后」的范围）
 */
import { DatabaseSync } from "node:sqlite";
import { 二期起键 } from "@/lib/enterprise/tri-state-quota";

const 参 = process.argv.slice(2);
const 库路径 = 参.find((x) => !x.startsWith("--"));
const 强 = 参.includes("--force");
if (!库路径) {
  console.error("用法：npx tsx scripts/ent-meaningless-p2-start.ts <crm.db> [--force]");
  process.exit(2);
}

const db = new DatabaseSync(库路径);
const 现 = db.prepare('SELECT value FROM "Setting" WHERE key = ?').get(二期起键) as { value: string } | undefined;
const 有效 = (v: string): boolean => { try { return !Number.isNaN(new Date(JSON.parse(v)).getTime()); } catch { return false; } };
if (现 && 有效(现.value) && !强) {
  console.log(JSON.stringify({ 库: 库路径, 结果: "已存在，未覆盖", [二期起键]: JSON.parse(现.value) }));
  process.exit(0);
}
const 时刻 = new Date();
// updatedAt 跟库里已有行同一种存法（Prisma 在 SQLite 里存毫秒整数；老库个别是文本）
const 样 = db.prepare('SELECT typeof("updatedAt") AS t FROM "Setting" LIMIT 1').get() as { t: string } | undefined;
const 更 = 样?.t === "text" ? 时刻.toISOString() : 时刻.getTime();
db.prepare('INSERT INTO "Setting" (key, value, "updatedAt") VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, "updatedAt" = excluded."updatedAt"')
  .run(二期起键, JSON.stringify(时刻.toISOString()), 更);
console.log(JSON.stringify({ 库: 库路径, 结果: 现 ? "已覆盖" : "已写入", [二期起键]: 时刻.toISOString() }));
