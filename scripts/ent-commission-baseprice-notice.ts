/**
 * E-534 / M-提成-01：已在订单阶段、还没填项目底价的存量项目，给负责人各补一条站内提醒（不拦、不推进、不推飞书）。
 *
 *   CRM_ENTERPRISE=1 npx tsx --env-file=.env scripts/ent-commission-baseprice-notice.ts --dry
 *   CRM_ENTERPRISE=1 npx tsx --env-file=.env scripts/ent-commission-baseprice-notice.ts            # 正式写
 *
 * - --dry 只打印符合的条数和项目 id，库不动；正式写逐行打印「项目 id 新记 / 早有」
 * - 重跑不重复：和进订单时同一个 key（commission-base-price:项目 id），已有的原样跳过
 * - 占位负责人（待分配）、公海里、已删、负责人停用的不发
 * 规矩在 src/lib/project/commission-db.ts 的 补发补底价提醒（有单测）。正式库先备份、先报再写。
 */
import { prisma } from "@/lib/prisma";
import { 企业版 } from "@/lib/enterprise/switch";
import { 补发补底价提醒 } from "@/lib/project/commission-db";

async function main() {
  if (!企业版()) {
    console.error("只给企业版用：先设 CRM_ENTERPRISE=1");
    process.exit(2);
  }
  const 真写 = !process.argv.includes("--dry");
  const r = await prisma.$transaction((tx) =>
    补发补底价提醒(tx, 真写, (id, 新) => console.log(真写 ? `${new Date().toISOString()} ${id} ${新 ? "新记" : "早有"}` : `演练 ${id}`)),
    { timeout: 120_000 },
  );
  console.log(`${真写 ? "已写" : "演练，将写"}：符合 ${r.符合} 个项目${真写 ? `，新记 ${r.新记} 条（其余早有）` : ""}`);
}

main().finally(() => prisma.$disconnect());
