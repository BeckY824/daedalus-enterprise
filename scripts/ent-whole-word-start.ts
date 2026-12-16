/**
 * 整词重复启用时刻预写（T-0460，E-1358 选 A）：往 Setting 写 entWholeWordRepeatStartAt = 当下时刻（ISO）。一次性上线步骤。
 *
 * 为什么要预写：库里没有这个键 = 整词重复（「测试测试测试」）不判。部署完新代码后跑这个脚本，那一刻起写入的沟通才按新规则判；之前写入的沟通永远照原样（拨钟、额度、未计入标都不重判）。
 *
 * 并进部署的做法（审后修 9，三条缺一不可）：
 *   1. 新版本起来之后才跑（旧版本不认这个键，先写没有意义；先写再发版会让发版前后的沟通口径不一致）；
 *   2. 跑完脚本自己会再读一遍键，输出里「读回」= 写进去的值才算成；读回对不上脚本以退出码 1 结束，部署人也要再读一次键确认（输出的「读回」行就是证据）；
 *   3. 不带 --force：已有启用时刻就不动。第二次跑（重复部署、重跑）只打印现值、不覆盖、退出码 0；只有明确要重来一遍才加 --force，且要先报。
 *
 * 用法（代码副本根目录；3703 副本和 c2 同一个脚本，c2 写入仍按客户「先报再写」）：
 *   npx tsx scripts/ent-whole-word-start.ts <crm.db>            已有启用时刻就不动（幂等），只打印现值
 *   npx tsx scripts/ent-whole-word-start.ts <crm.db> --force    覆盖成当下时刻（重来一遍才用；会改变「启用后」的范围）
 */
import { DatabaseSync } from "node:sqlite";
import { 整词起键 } from "@/lib/enterprise/tri-state-quota";

const 参 = process.argv.slice(2);
const 库路径 = 参.find((x) => !x.startsWith("--"));
const 强 = 参.includes("--force");
if (!库路径) {
  console.error("用法：npx tsx scripts/ent-whole-word-start.ts <crm.db> [--force]");
  process.exit(2);
}

const db = new DatabaseSync(库路径);
const 现 = db.prepare('SELECT value FROM "Setting" WHERE key = ?').get(整词起键) as { value: string } | undefined;
const 有效 = (v: string): boolean => { try { return !Number.isNaN(new Date(JSON.parse(v)).getTime()); } catch { return false; } };
if (现 && 有效(现.value) && !强) {
  console.log(JSON.stringify({ 库: 库路径, 结果: "已存在，未覆盖", [整词起键]: JSON.parse(现.value) }));
  process.exit(0);
}
const 时刻 = new Date();
// updatedAt 跟库里已有行同一种存法（Prisma 在 SQLite 里存毫秒整数；老库个别是文本）
const 样 = db.prepare('SELECT typeof("updatedAt") AS t FROM "Setting" LIMIT 1').get() as { t: string } | undefined;
const 更 = 样?.t === "text" ? 时刻.toISOString() : 时刻.getTime();
db.prepare('INSERT INTO "Setting" (key, value, "updatedAt") VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, "updatedAt" = excluded."updatedAt"')
  .run(整词起键, JSON.stringify(时刻.toISOString()), 更);
const 读回 = db.prepare('SELECT value FROM "Setting" WHERE key = ?').get(整词起键) as { value: string } | undefined;
const 对上 = !!读回 && JSON.parse(读回.value) === 时刻.toISOString();
console.log(JSON.stringify({ 库: 库路径, 结果: 现 ? "已覆盖" : "已写入", [整词起键]: 时刻.toISOString(), 读回: 读回 ? JSON.parse(读回.value) : null, 读回对上: 对上 }));
if (!对上) process.exit(1);
