/**
 * 有效沟通二期（P-沟通-16 统计分列）：给存量沟通补「不算有效沟通」标记（EntFollowUpInvalid，迁移 198）。一次性数据脚本。
 *
 * 只处理 createdAt ≥ 二期启用时刻的沟通（E-562：历史判定不动、不做存量回填；统计「无效」和「未计入」只覆盖启用后写入的）。
 * 库里没有启用时刻（还没跑 scripts/ent-meaningless-p2-start.ts）→ 报错退出 2，不写。保留这个脚本只当安全网：
 * 保存时标记丢了 / 漏了的补上（服务端保存沟通时本来就会记），不是上线必跑步骤。
 * 判定不手填：同一个函数 tri-state-quota.ts 无效沟通原因of（词表读库里 Setting 占位词键 / 敷衍词键，二期启用时刻读 二期起键；
 * AI 起草的按生成结果判；重复上一条只认已存的 EntFollowUpDup，不翻旧账）。
 * E-562 待定的 4 个入口带出的沟通（EntFollowUpP2Pending，迁移 199）不扫、不记。任务、提醒、同号再次录入的系统留痕不是沟通，不记。只写 EntFollowUpInvalid 这一张表（和现有标记不一致的才写），不动沟通本身。
 *
 * **只写副本**：正式库写入另走流程（先报客户再写）。用法（代码副本根目录）：
 *   npx tsx scripts/ent-meaningless-invalid-backfill.ts <crm.db> --dry-run            只数：会新记几条、删几条、改几条、按原因分布
 *   CONFIRM=yes npx tsx scripts/ent-meaningless-invalid-backfill.ts <crm.db> --write  写（每批 500 条一个事务）
 * 幂等：再跑一遍只补差异。后台改了占位词 / 敷衍词表时服务端会自己重算（tri-state-actions.ts 词表改了），这个脚本只给存量和上线首次用。
 */
import { DatabaseSync } from "node:sqlite";
import { 二期起键, 占位词键, 敷衍词键, 默认占位词, 默认敷衍词, 规整占位词, 无效沟通原因of, 不算沟通的类型 } from "@/lib/enterprise/tri-state-quota";

const 参 = process.argv.slice(2);
const 库路径 = 参.find((x) => !x.startsWith("--"));
const 写 = 参.includes("--write");
if (!库路径 || (!写 && !参.includes("--dry-run"))) {
  console.error("用法：npx tsx scripts/ent-meaningless-invalid-backfill.ts <crm.db> --dry-run | (CONFIRM=yes ... --write)");
  process.exit(2);
}
if (写 && process.env.CONFIRM !== "yes") {
  console.error("写库要带 CONFIRM=yes（只写副本；正式库写入另走流程）");
  process.exit(2);
}

const db = new DatabaseSync(库路径);
const 设置 = (k: string): unknown => {
  const r = db.prepare('SELECT value FROM "Setting" WHERE key = ?').get(k) as { value: string } | undefined;
  if (!r) return undefined;
  try { return JSON.parse(r.value); } catch { return undefined; }
};
const 起原 = 设置(二期起键);
const 起 = typeof 起原 === "string" && !Number.isNaN(new Date(起原).getTime()) ? new Date(起原) : null;
if (!起) {
  console.error(`库里没有（或存坏了）${二期起键}：二期未启用，不回填。先跑 scripts/ent-meaningless-p2-start.ts <crm.db> 预写启用时刻`);
  process.exit(2);
}
const 词表 = Object.defineProperty(
  [...(规整占位词(设置(占位词键)) ?? 默认占位词)], "敷衍", { value: 规整占位词(设置(敷衍词键)) ?? 默认敷衍词, enumerable: false },
);
Object.defineProperty(词表, "二期起", { value: 起, enumerable: false });

const 时刻 = (v: unknown): Date | null => {
  if (v === null || v === undefined) return null;
  const n = typeof v === "number" || typeof v === "bigint" ? Number(v) : /^\d+$/.test(String(v)) ? Number(v) : Date.parse(String(v));
  return Number.isNaN(n) ? null : new Date(n);
};
const AI们 = new Set((db.prepare('SELECT "followUpId" AS id FROM "FollowUpSource"').all() as { id: string }[]).map((x) => x.id));
const 重复们 = new Set((db.prepare('SELECT "followUpId" AS id FROM "EntFollowUpDup"').all() as { id: string }[]).map((x) => x.id));
const 现有 = new Map((db.prepare('SELECT "followUpId" AS id, reason FROM "EntFollowUpInvalid"').all() as { id: string; reason: string }[]).map((x) => [x.id, x.reason]));

const 要写: { id: string; 因: string | null }[] = [];
const 分布: Record<string, number> = {};
let 扫 = 0;
for (const f of db.prepare('SELECT id, type, title, content, "createdAt" AS cat FROM "FollowUp" WHERE NOT EXISTS (SELECT 1 FROM "EntFollowUpP2Pending" p WHERE p."followUpId" = "FollowUp"."id")').all() as { id: string; type: string; title: string; content: string | null; cat: unknown }[]) {
  const 写入 = 时刻(f.cat);
  if (!写入 || 写入.getTime() < 起.getTime()) continue; // 启用前写入的：不动
  扫++;
  const 是沟通 = !不算沟通的类型.includes(f.type) && !(f.title ?? "").startsWith("同号再次录入");
  const 因 = 是沟通 ? 无效沟通原因of(f.content, { 占位词: 词表, AI生成: AI们.has(f.id), 重复上一条: 重复们.has(f.id), 写入 }) : null;
  if (因) 分布[因] = (分布[因] ?? 0) + 1;
  if ((现有.get(f.id) ?? null) !== 因) 要写.push({ id: f.id, 因 });
}
const 新记 = 要写.filter((x) => x.因 && !现有.has(x.id)).length;
const 删 = 要写.filter((x) => !x.因).length;
console.log(JSON.stringify({ 库: 库路径, 模式: 写 ? "write" : "dry-run", 扫, 二期启用时刻: 起?.toISOString() ?? null, 现有标记: 现有.size, 按原因: 分布, 新记, 删, 改: 要写.length - 新记 - 删 }));

if (写) {
  const 批 = 500;
  for (let i = 0; i < 要写.length; i += 批) {
    db.exec("BEGIN");
    try {
      for (const x of 要写.slice(i, i + 批)) {
        if (x.因) db.prepare('INSERT INTO "EntFollowUpInvalid" ("followUpId", reason) VALUES (?, ?) ON CONFLICT("followUpId") DO UPDATE SET reason = excluded.reason').run(x.id, x.因);
        else db.prepare('DELETE FROM "EntFollowUpInvalid" WHERE "followUpId" = ?').run(x.id);
      }
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  console.log(`已写 ${要写.length} 条`);
}
