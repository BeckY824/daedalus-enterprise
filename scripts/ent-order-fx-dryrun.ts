/**
 * 历史外币订单赢单日汇率空跑（1217A-191）：只读、不写库、不连 c2 以外的任何库（库由 DATABASE_URL 指定，开发副本里指向测试库）。
 * 默认只数外币单；加 --probe 才按赢单日去取汇率（真接口、结果只在内存，不写汇率缓存），数能取到 / 取不到几单。输出只有笔数。
 * 用法：CRM_ENTERPRISE=1 DATABASE_URL=file:<库路径> npx tsx scripts/ent-order-fx-dryrun.ts [--probe]
 */
import "../src/flows-boot/ai-call-hooks"; // 调模型底层的登记（T-1798）
import { prisma } from "@/lib/prisma";
import { getFxRate, memoryFxCache } from "@/lib/fx";
import { 空跑赢单汇率 } from "@/packs/finance/lib/order-fx-dryrun";

async function main() {
  if (!process.env.DATABASE_URL || !process.env.CRM_ENTERPRISE) { console.error("要同时设 DATABASE_URL 和 CRM_ENTERPRISE=1"); process.exit(2); }
  const 缓存 = memoryFxCache();
  const 取 = process.argv.includes("--probe")
    ? async (currency: string, day: string) => (await getFxRate({ currency, day }, { now: () => new Date(), cache: 缓存, timeoutMs: 3000, attempts: 2 })).ok
    : undefined;
  console.log(JSON.stringify(await 空跑赢单汇率(prisma, 取), null, 2));
}
main().then(() => process.exit(0), (e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
