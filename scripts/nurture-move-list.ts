/**
 * 隐藏潜客培育（M-节点-12 ③）：「将挪到线索验证的项目」清单，只读。给总控先报 Even（Even 要求「要开之前先发清单」）。
 * 口径同 src/lib/project/nurture-hide-move.ts 挪动条件：线索 · 潜客培育（潜客培育没有旧名，只认这个名）、没结局、不在公海、没删、来源不是仅记录用。
 * 只出项目号（项目 id）和负责人 id，不出客户名、项目名。库用只读方式打开，一行不写。
 * 用法：npx tsx scripts/nurture-move-list.ts <crm.db> [--csv <输出文件>]
 */
import { DatabaseSync } from "node:sqlite";
import { writeFileSync } from "node:fs";

const args = process.argv.slice(2);
const csvAt = args.indexOf("--csv");
const csv = csvAt >= 0 ? args[csvAt + 1] : undefined;
const 位置 = args.filter((a, i) => !a.startsWith("--") && !(csvAt >= 0 && i === csvAt + 1));
if (位置.length !== 1 || (csvAt >= 0 && !csv) || args.some((a) => a.startsWith("--") && a !== "--csv")) {
  console.error("用法：npx tsx scripts/nurture-move-list.ts <crm.db> [--csv <输出文件>]");
  process.exit(2);
}
// 潜客培育没有旧名（stage-dict.ts 企业版旧名换新名 里没有它）
const 名们 = ["潜客培育"];
const db = new DatabaseSync(位置[0], { readOnly: true });
const 行们 = db.prepare(
  `SELECT id, ownerId FROM Project WHERE phase = '线索' AND node IN (${名们.map(() => "?").join(",")}) AND result IS NULL AND pooledAt IS NULL AND deletedAt IS NULL AND (source IS NULL OR source <> 'record-only') ORDER BY id`,
).all(...名们) as { id: string; ownerId: string }[];
const 转 = (db.prepare("SELECT COUNT(*) AS n FROM FollowPlan WHERE autoBy = 'mql-nurture' AND done = 0 AND projectId IN (SELECT id FROM Project WHERE phase = '线索' AND node = '潜客培育' AND result IS NULL AND pooledAt IS NULL AND deletedAt IS NULL AND (source IS NULL OR source <> 'record-only'))").get() as { n: number }).n;
console.log(`将挪动 ${行们.length} 个项目（项目号、负责人 id；不含客户名），将转为普通跟进计划 ${转} 条`);
const 文本 = ["项目号,负责人", ...行们.map((r) => `${r.id},${r.ownerId}`)].join("\n") + "\n";
if (csv) writeFileSync(csv, 文本);
else console.log(文本);
db.close();
