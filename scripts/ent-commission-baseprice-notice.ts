/**
 * E-534 / M-提成-01：已在订单阶段、还没填项目底价的存量项目，给负责人各补一条站内提醒（不拦、不推进、不推飞书）。
 *
 *   CRM_ENTERPRISE=1 npx tsx --env-file=.env scripts/ent-commission-baseprice-notice.ts --dry --since 2026-10-30
 *   CRM_ENTERPRISE=1 npx tsx --env-file=.env scripts/ent-commission-baseprice-notice.ts --since 2026-10-30   # 正式写
 *
 * - --since 必填（北京日期 YYYY-MM-DD，按北京 00:00），只补该日（含）之后进入订单阶段的；不给就报错退出
 * - --dry 只打印符合的条数和项目 id，库不动；--dry 逐行标「早有 / 将新记」；正式写事务提交后逐行打印「项目 id 新记 / 早有」
 * - 重跑不重复：和进订单时同一个 key（commission-base-price:项目 id），已有的原样跳过
 * - 占位负责人（待分配）、公海里、已删、负责人停用的不发
 * 规矩在 src/packs/finance/lib/commission-baseprice-resend.ts 的 补发补底价提醒（有单测）。正式库先备份、先报再写。
 */
import "../src/flows-boot/ai-call-hooks"; // 调模型底层的登记（T-1798）
import { prisma } from "@/lib/prisma";
import { 企业版 } from "@/lib/switch";
import { 补底价键 } from "@/packs/finance/lib/commission-db";
import { 补发补底价提醒 } from "@/packs/finance/lib/commission-baseprice-resend";

async function main() {
  if (!企业版()) {
    console.error("只给企业版用：先设 CRM_ENTERPRISE=1");
    process.exit(2);
  }
  const i = process.argv.indexOf("--since");
  const 日 = i >= 0 ? process.argv[i + 1] : undefined;
  if (!日 || !/^\d{4}-\d{2}-\d{2}$/.test(日) || Number.isNaN(new Date(`${日}T00:00:00+08:00`).getTime())) {
    console.error("必须给 --since YYYY-MM-DD（北京日期）");
    process.exit(2);
  }
  const since = new Date(`${日}T00:00:00+08:00`);
  // 2026-02-30 这类会被 Date 顺延成 03-02：换回北京日期和输入不一致就报错
  if (new Date(since.getTime() + 8 * 3600_000).toISOString().slice(0, 10) !== 日) {
    console.error(`--since ${日} 不是有效的北京日期`);
    process.exit(2);
  }
  const 真写 = !process.argv.includes("--dry");
  // 逐行日志先收集，事务提交后再打印（回滚了就不留「已记」的假日志）；--dry 也只标是否已有提醒
  const 行: string[] = [];
  const r = await prisma.$transaction(async (tx) => {
    const 已有 = new Set((await tx.entNotice.findMany({ where: { dedupeKey: { startsWith: "commission-base-price:" } }, select: { dedupeKey: true } })).map((n) => n.dedupeKey));
    return 补发补底价提醒(tx, 真写, since, (id, 新) =>
      行.push(真写 ? `${new Date().toISOString()} ${id} ${新 ? "新记" : "早有"}` : `演练 ${id} ${已有.has(补底价键(id)) ? "早有" : "将新记"}`));
  }, { timeout: 120_000 });
  for (const l of 行) console.log(l);
  console.log(`${真写 ? "已写" : "演练，将写"}：符合 ${r.符合} 个项目（进入时刻取自节点记录 ${r.来源.节点记录}、取自创建时间 ${r.来源.创建时间}）${真写 ? `，新记 ${r.新记} 条（其余早有）` : ""}`);
}

main().finally(() => prisma.$disconnect());
