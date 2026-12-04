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
 * 拿到写锁后逐行打出每条要重置的链改前的 since / overdueAt / overdue2At 和项目 id（stdout，并落文件：--log <路径>）；实际改上的每条再追加一行「已改 …」，回滚只认「已改」行。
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

// 自建 / 自领的在跑链（和原 自助起算 对齐）：没停、持有人 = 项目负责人、线索阶段在手上、没填指定回复时间、不是导入件（importedAt 空）、
// 负责人有销售业务角色、链上第一位（transfers = 0：没被自动转过；停表顺延会挪 since，所以不拿 since == anchorAt 认第一位）；
// 起点是建档那一刻且持有人就是建的人（自建），或起点是持有人给自己的 pool-claim 那一刻（自领）。分配 / 转来的不动
type 链行 = { projectId: string; anchorAt: unknown; holderId: string; transfers: number; since: unknown; overdueAt: unknown; overdue2At: unknown; createdAt: unknown; creatorId: string };
const 候选查 = db.prepare(
  `SELECT r.projectId, r.anchorAt, r.holderId, r.transfers, r.since, r.overdueAt, r.overdue2At, p.createdAt AS createdAt, p.creatorId AS creatorId
   FROM "EntReplyOverdue" r JOIN "Project" p ON p.id = r.projectId
   WHERE r.stoppedAt IS NULL AND r.holderId = p.ownerId AND p.phase = '线索' AND p.result IS NULL AND p.deletedAt IS NULL
     AND p.replyStartAt IS NULL AND p.replyEndAt IS NULL AND p.importedAt IS NULL
     AND EXISTS (SELECT 1 FROM "EntMember" m WHERE m.userId = r.holderId AND (',' || REPLACE(m.bizRole, ' ', '') || ',') LIKE '%,sales,%')`,
);
const 自领们 = db.prepare('SELECT at FROM "ProjectNodeLog" WHERE projectId = ? AND kind = \'pool-claim\' AND userId = ? AND toOwnerId = ?');
// 手动换负责人不加 transfers、anchorAt 也不变（reply-overdue.ts 手动换人那支）：自建 u1 → 手动换给 u2 → 换回 u1，transfers 仍 0、holder = creator，
// 看着像链首其实不是。所以起点之后有「转给现持有人」的 transfer 留痕就不动
const 转入们 = db.prepare('SELECT at FROM "ProjectNodeLog" WHERE projectId = ? AND kind = \'transfer\' AND toOwnerId = ?');
// 时刻解析不出而被排除的条数（起点 anchorAt 或转入留痕 at 读不出来）：宁可不动，但要单独说，免得悄悄少重置
let 解析不出 = 0;
const 要重置 = (候选: 链行[]): 链行[] => 候选.filter((r) => {
  if (Number(r.transfers) !== 0) return false; // 只认链上第一位（没被转过）
  const 起 = 毫秒(r.anchorAt);
  const 自领行 = 自领们.all(r.projectId, r.holderId, r.holderId) as { at: unknown }[];
  if (起 === null) {
    // 起点读不出：只有看着像自建 / 自领的（持有人 = 创建人，或有自领留痕）才算「解析不出」；别的本来就不会重置，不计
    if (r.holderId === r.creatorId || 自领行.length > 0) 解析不出++;
    return false;
  }
  const 自建 = r.holderId === r.creatorId && 毫秒(r.createdAt) === 起;
  const 自领 = 自领行.some((x) => 毫秒(x.at) === 起);
  if (!自建 && !自领) return false; // 判完不是自建 / 自领：不重置，也不计解析不出
  // 起点之后被转回来的，不是链首；转入留痕时间读不出的宁可不动（只在已判是自建 / 自领之后才计数）
  if ((转入们.all(r.projectId, r.holderId) as { at: unknown }[]).some((x) => { const t = 毫秒(x.at); if (t === null) 解析不出++; return t === null || t > 起; })) return false;
  return true;
});
const 读现 = () => db.prepare('SELECT value FROM "Setting" WHERE key = ?').get(首条起键) as { value: string } | undefined;
const 读候选 = (): 链行[] => { 解析不出 = 0; return 要重置(候选查.all() as 链行[]); };
const 报解析不出 = () => {
  if (!解析不出) return;
  const 话 = `at 解析不出而排除 ${解析不出} 条（起点或转入留痕时间读不出，未重置，请人工核对）`;
  console.log(话);
  追加(`# ${话}\n`);
};

const 追加 = (t: string) => { if (日志路径) fs.appendFileSync(日志路径, t); };
// 追加不覆盖：写完再跑一遍（幂等再跑 / 空跑）清单是空的，覆盖会丢回滚依据；首行带启用时刻旧值（--force 时要用）
const 头 = (时刻: Date, 现: { value: string } | undefined, 链: 链行[]) => {
  const 改前 = 链.map((r) => JSON.stringify({ projectId: r.projectId, since: r.since, overdueAt: r.overdueAt, overdue2At: r.overdue2At }));
  for (const l of 改前) console.log(`改前 ${l}`);
  追加(`# ${时刻.toISOString()} ${库路径}${空跑 ? " (dry-run)" : ""} 启用时刻旧值=${现 ? 现.value : "无"}\n${改前.map((l) => `改前 ${l}`).join("\n")}${改前.length ? "\n" : ""}`);
};
const 摘要of = (现: { value: string } | undefined, 链: 链行[]) => ({ 库: 库路径, 启用时刻现值: 现 && 有效(现.value) ? JSON.parse(现.value) : null, 会重置的链: 链.length, 项目ids: 链.map((r) => r.projectId) });

if (空跑) {
  const 现 = 读现(), 已有 = !!(现 && 有效(现.value)), 链 = 读候选();
  if (已有 && !强) {
    const 话 = "以下清单不会执行：库里已有启用时刻，不加 --force 不写也不重置";
    console.log(话);
    追加(`# ${话}\n`);
  }
  头(new Date(), 现, 链);
  报解析不出();
  console.log(JSON.stringify({ ...摘要of(现, 链), 结果: !已有 || 强 ? "空跑：会写启用时刻并重置上面这些链" : "空跑：已有启用时刻，不会写也不会重置（加 --force 才重来）" }));
  process.exit(0);
}
// 先试写一次日志（追加表头行）：写不进就退出码 2、不进事务，免得改了库却落不了回滚依据
try {
  追加(`# ${new Date().toISOString()} ${库路径} 开始（日志可写）\n`);
} catch (e) {
  console.error(`--log 文件写不进：${(e as Error).message}`);
  process.exit(2);
}
// since / updatedAt 跟 EntReplyOverdue 自己列里已有行同一种存法（Prisma 在 SQLite 里存毫秒整数；老库个别是文本）；Setting.updatedAt 同它
const 样 = db.prepare('SELECT typeof(since) AS t FROM "EntReplyOverdue" WHERE since IS NOT NULL LIMIT 1').get() as { t: string } | undefined;
const 存 = (d: Date): number | string => (样?.t === "text" ? d.toISOString() : d.getTime());
// 先拿写锁再读候选、取时刻：读到的清单和启用时刻都在锁内，老服务写不进来；下面的守卫只做兜底
db.exec("BEGIN IMMEDIATE");
let 事务中 = true;
try {
  const 现 = 读现(), 已有 = !!(现 && 有效(现.value));
  if (已有 && !强) {
    追加(`# ${new Date().toISOString()} ${库路径} 已有启用时刻，未改 启用时刻旧值=${现!.value}\n`); // 先写日志再 COMMIT
    db.exec("COMMIT");
    事务中 = false;
    console.log(JSON.stringify({ ...摘要of(现, []), 结果: "已存在，未覆盖、链未重置" }));
    process.exit(0);
  }
  const 链 = 读候选();
  const 时刻 = new Date();
  头(时刻, 现, 链);
  报解析不出();
  db.prepare('INSERT INTO "Setting" (key, value, "updatedAt") VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, "updatedAt" = excluded."updatedAt"')
    .run(首条起键, JSON.stringify(时刻.toISOString()), 存(时刻));
  const 改 = db.prepare('UPDATE "EntReplyOverdue" SET since = ?, overdueAt = NULL, overdue2At = NULL, "updatedAt" = ? WHERE projectId = ? AND stoppedAt IS NULL AND holderId = ? AND since IS ? AND transfers = 0');
  let 改了 = 0;
  const 跳过: string[] = [];
  for (const r of 链) {
    const 回 = 改.run(存(时刻), 存(时刻), r.projectId, r.holderId, r.since as never) as { changes: number | bigint };
    if (Number(回.changes) > 0) {
      改了 += Number(回.changes);
      // 回滚依据只认这些「已改」行：被守卫跳过的没改，不能按「改前」行还原
      追加(`已改 ${r.projectId} 旧since=${JSON.stringify(r.since)} 旧overdueAt=${JSON.stringify(r.overdueAt)} 旧overdue2At=${JSON.stringify(r.overdue2At)}\n`);
    } else 跳过.push(r.projectId);
  }
  if (跳过.length) {
    console.log(`守卫跳过 ${跳过.length} 条（读后被改过）：${跳过.join(",")}`);
    追加(`守卫跳过 ${跳过.join(",")}\n`);
  }
  console.log(`实际重置 ${改了} 条（读到 ${链.length} 条）`);
  db.exec("COMMIT");
  事务中 = false;
  console.log(JSON.stringify({ ...摘要of(现, 链), 结果: 已有 ? "已覆盖并重置链" : "已写入并重置链", [首条起键]: 时刻.toISOString() }));
} catch (e) {
  // 只在事务还开着时回滚；回滚 / 落日志再出错不盖掉原因
  if (事务中) {
    try { db.exec("ROLLBACK"); } catch (e2) { console.error(`回滚也失败：${(e2 as Error).message}`); }
    try { 追加("# 异常已回滚，上面的「已改」行作废\n"); } catch { /* 日志写不进也不盖原因 */ }
  }
  throw e;
}
