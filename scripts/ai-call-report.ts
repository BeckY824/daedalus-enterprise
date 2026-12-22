/**
 * AI 调用明细汇总（1214A-09，只读）：给起止时间，按天 / 按功能 / 按模型汇总次数和 token，实数、估算分开列。
 *
 *   npx tsx scripts/ai-call-report.ts <库文件> <起 ISO 时刻> <止 ISO 时刻（不含）>
 *   例：npx tsx scripts/ai-call-report.ts ./prisma/prod.db 2026-01-01T00:00:00+08:00 2026-02-01T00:00:00+08:00
 *
 * 数据来自操作日志里 action=ai_call 的行（src/lib/ai-call-log.ts 写的）；只读打开，一行不写；不输出任何人名和内容。
 * 「按天」按北京时间（UTC+8）切日。「估」= 回包没带 usage、按字符估的那几次。
 */
import { DatabaseSync } from "node:sqlite";
import { 汇总调用明细, 打印汇总, 汇总结果, 打印结果, type 明细行 } from "../src/lib/ai-call-report-core";

const [库, 起, 止] = process.argv.slice(2);
if (!库 || !起 || !止 || Number.isNaN(Date.parse(起)) || Number.isNaN(Date.parse(止))) {
  console.error("用法：npx tsx scripts/ai-call-report.ts <库文件> <起 ISO 时刻> <止 ISO 时刻（不含）>");
  process.exit(2);
}
const 只读打开 = DatabaseSync as unknown as new (路径: string, 选项: { readOnly: boolean }) => DatabaseSync;
const db = new 只读打开(库, { readOnly: true });
const 行们 = db.prepare("SELECT at, entityId, detail FROM AuditLog WHERE action = 'ai_call'").all() as { at: unknown; entityId: unknown; detail: unknown }[];
const 明细: 明细行[] = 行们.map((r) => ({ at: r.at as number | string, 功能: String(r.entityId ?? ""), detail: typeof r.detail === "string" ? r.detail : null }));
console.log(打印汇总(汇总调用明细(明细, Date.parse(起), Date.parse(止))));
console.log(打印结果(汇总结果(明细, Date.parse(起), Date.parse(止))));
