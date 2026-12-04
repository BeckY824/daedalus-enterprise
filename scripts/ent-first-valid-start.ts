/**
 * 首条有效统一尺子启用时刻预写（E-843 / E-848）：往 Setting 写 entFirstValidStartAt = 当下时刻（ISO），一次性上线步骤。
 *
 * 为什么要预写：读路径不写库，库里没有这个键 = 新门槛（10 字 / 5 词、附件认法、同客户复制不算）未启用，全部照老口径。
 * 部署完新代码后跑这个脚本，那一刻起写入的沟通才按新门槛判；之前写入的沟通永远照老门槛（历史不重判）。字数 / 词数不写，读不到走默认 10 / 5。
 *
 * 同一脚本顺手做第二件事：部署时已经在跑的「自建 / 自领」那批链（原来 4 个工作小时、没填指定回复时间的），按新的 30 / 60 / 90 起点重置到启用时刻：
 * since = 启用时刻、清掉第一次 / 第二次提醒发出时刻（不拿旧起点去算，免得一启用就立刻提醒、提前收回）；已停的链、约了回复时间的链、分配 / 转来的链不动。
 *
 * 部署顺序（写死）：先备份库（c2 用现成备份脚本 / 复制 crm.db），再在**重启服务前**跑本脚本——老代码不认这个键，先跑无害；跑完再重启新代码。
 * 写库前逐行打出每条要重置的链改前的 since / overdueAt / overdue2At 和项目 id（stdout，并落文件：--log <路径>），出事能照着还原。
 *
 * 用法（代码副本根目录；3703 副本和 c2 同一个脚本，c2 写入仍按「先报再写」）：
 *   npx tsx scripts/ent-first-valid-start.ts <crm.db> --dry-run   空跑：只打印启用时刻现值和会重置的条数 / 项目 id，不写库
 *   npx tsx scripts/ent-first-valid-start.ts <crm.db>             写入；已有启用时刻就整个不动（幂等，链也不重置）
 *   npx tsx scripts/ent-first-valid-start.ts <crm.db> --force     覆盖成当下时刻并重置链（重来一遍才用）
 *   加 --log <文件>：改前逐行（项目 id、since、overdueAt、overdue2At）同时落到这个文件（空跑也落）
 */
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import { 首条起键 } from "@/lib/enterprise/tri-state-quota";

const 参 = process.argv.slice(2);
const 日志位 = 参.indexOf("--log");
const 日志路径 = 日志位 >= 0 ? 参[日志位 + 1] : undefined;
if (日志位 >= 0 && (!日志路径 || 日志路径.startsWith("--"))) {
  console.error("--log 后面要跟日志文件路径");
  process.exit(2);
}
const 库路径 = 参.find((x, i) => !x.startsWith("--") && (日志位 < 0 || i !== 日志位 + 1));
const 空跑 = 参.includes("--dry-run");
const 强 = 参.includes("--force");
if (!库路径) {
  console.error("用法：npx tsx scripts/ent-first-valid-start.ts <crm.db> [--dry-run] [--force] [--log <文件>]");
  process.exit(2);
}

const db = new DatabaseSync(库路径);
db.exec("PRAGMA busy_timeout = 5000"); // c2 上老服务还在跑（重启前跑），等它的写锁，不直接报 SQLITE_BUSY
const 毫秒 = (v: unknown): number | null => {
  if (v === null || v === undefined) return null;
  const t = typeof v === "number" ? v : new Date(String(v)).getTime();
  return Number.isNaN(t) ? null : t;
};
const 有效 = (v: string): boolean => { try { return !Number.isNaN(new Date(JSON.parse(v)).getTime()); } catch { return false; } };

const 现 = db.prepare('SELECT value FROM "Setting" WHERE key = ?').get(首条起键) as { value: string } | undefined;
const 已有 = !!(现 && 有效(现.value));
const 要动 = !已有 || 强;

// 自建 / 自领的在跑链（和原 自助起算 对齐）：没停、持有人 = 项目负责人、线索阶段在手上、没填指定回复时间、不是导入件（importedAt 空）、
// 负责人有销售业务角色、链上第一位（transfers = 0：没被自动转过；停表顺延会挪 since，所以不拿 since == anchorAt 认第一位）；
// 起点是建档那一刻且持有人就是建的人（自建），或起点是持有人给自己的 pool-claim 那一刻（自领）。分配 / 转来的不动
type 链行 = { projectId: string; anchorAt: unknown; holderId: string; transfers: number; since: unknown; overdueAt: unknown; overdue2At: unknown; createdAt: unknown; creatorId: string };
const 候选 = db.prepare(
  `SELECT r.projectId, r.anchorAt, r.holderId, r.transfers, r.since, r.overdueAt, r.overdue2At, p.createdAt AS createdAt, p.creatorId AS creatorId
   FROM "EntReplyOverdue" r JOIN "Project" p ON p.id = r.projectId
   WHERE r.stoppedAt IS NULL AND r.holderId = p.ownerId AND p.phase = '线索' AND p.result IS NULL AND p.deletedAt IS NULL
     AND p.replyStartAt IS NULL AND p.replyEndAt IS NULL AND p.importedAt IS NULL
     AND EXISTS (SELECT 1 FROM "EntMember" m WHERE m.userId = r.holderId AND (',' || REPLACE(m.bizRole, ' ', '') || ',') LIKE '%,sales,%')`,
).all() as 链行[];
const 自领们 = db.prepare('SELECT at FROM "ProjectNodeLog" WHERE projectId = ? AND kind = \'pool-claim\' AND userId = ? AND toOwnerId = ?');
const 要重置 = 候选.filter((r) => {
  const 起 = 毫秒(r.anchorAt);
  if (起 === null || Number(r.transfers) !== 0) return false; // 只认链上第一位（没被转过）
  if (r.holderId === r.creatorId && 毫秒(r.createdAt) === 起) return true; // 自建
  return (自领们.all(r.projectId, r.holderId, r.holderId) as { at: unknown }[]).some((x) => 毫秒(x.at) === 起); // 自领
});

const 时刻 = new Date();
const 改前 = 要重置.map((r) => JSON.stringify({ projectId: r.projectId, since: r.since, overdueAt: r.overdueAt, overdue2At: r.overdue2At }));
const 摘要 = { 库: 库路径, 启用时刻现值: 已有 ? JSON.parse(现!.value) : null, 会重置的链: 要重置.length, 项目ids: 要重置.map((r) => r.projectId) };
for (const l of 改前) console.log(`改前 ${l}`);
// 追加不覆盖：写完再跑一遍（幂等再跑 / 空跑）清单是空的，覆盖会丢回滚依据；首行带启用时刻旧值（--force 时要用）
if (日志路径) fs.appendFileSync(日志路径, `# ${时刻.toISOString()} ${库路径}${空跑 ? " (dry-run)" : ""} 启用时刻旧值=${现 ? 现.value : "无"}\n${改前.map((l) => `改前 ${l}`).join("\n")}\n`);
if (空跑) {
  console.log(JSON.stringify({ ...摘要, 结果: 要动 ? "空跑：会写启用时刻并重置上面这些链" : "空跑：已有启用时刻，不会写也不会重置（加 --force 才重来）" }));
  process.exit(0);
}
if (!要动) {
  console.log(JSON.stringify({ ...摘要, 结果: "已存在，未覆盖、链未重置" }));
  process.exit(0);
}
// since / updatedAt 跟 EntReplyOverdue 自己列里已有行同一种存法（Prisma 在 SQLite 里存毫秒整数；老库个别是文本）；Setting.updatedAt 同它
const 样 = db.prepare('SELECT typeof(since) AS t FROM "EntReplyOverdue" WHERE since IS NOT NULL LIMIT 1').get() as { t: string } | undefined;
const 存 = (d: Date): number | string => (样?.t === "text" ? d.toISOString() : d.getTime());
db.exec("BEGIN IMMEDIATE");
try {
  db.prepare('INSERT INTO "Setting" (key, value, "updatedAt") VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, "updatedAt" = excluded."updatedAt"')
    .run(首条起键, JSON.stringify(时刻.toISOString()), 存(时刻));
  // 守卫：读完到写之前老服务可能把链转给了别人 / 已挪过起点，只改和读到时一样的那行
  const 改 = db.prepare('UPDATE "EntReplyOverdue" SET since = ?, overdueAt = NULL, overdue2At = NULL, "updatedAt" = ? WHERE projectId = ? AND stoppedAt IS NULL AND holderId = ? AND since IS ? AND transfers = 0');
  let 改了 = 0;
  for (const r of 要重置) {
    const 回 = 改.run(存(时刻), 存(时刻), r.projectId, r.holderId, r.since as never) as { changes: number | bigint };
    改了 += Number(回.changes);
  }
  console.log(`实际重置 ${改了} 条（读到 ${要重置.length} 条，差的是读后被老服务改过的）`);
  db.exec("COMMIT");
} catch (e) {
  db.exec("ROLLBACK");
  throw e;
}
console.log(JSON.stringify({ ...摘要, 结果: 已有 ? "已覆盖并重置链" : "已写入并重置链", [首条起键]: 时刻.toISOString() }));
