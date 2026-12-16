/**
 * 历史外币订单的赢单日汇率空跑（1217A-191）：只读、不写库、不落名单，只出笔数。赢单日 = 项目最早一条「进订单」节点记录的北京日，没有记录的单单独数「没有赢单日」。
 * 取汇率的函数由调用方给（脚本传真接口、测试传假的）；不给 = 只数外币单、不探汇率。输出里没有名称、号码、金额。
 */
import type { Prisma } from "@/generated/prisma";
import { 默认币种 } from "@/lib/currency";
import { dayjs } from "@/lib/utils";

export type 空跑结果 = { 外币单: number; 没有赢单日: number; 按币种: Record<string, { 单数: number; 能取到?: number; 取不到?: number }> };
export type 取汇率 = (currency: string, day: string) => Promise<boolean>;

export async function 空跑赢单汇率(db: Pick<Prisma.TransactionClient, "project" | "projectNodeLog" | "entProjectContract">, 取?: 取汇率): Promise<空跑结果> {
  const 们 = await db.project.findMany({ where: { phase: "订单", deletedAt: null }, select: { id: true, contractCurrency: true, settleCurrency: true } });
  const 出: 空跑结果 = { 外币单: 0, 没有赢单日: 0, 按币种: {} };
  for (const p of 们) {
    const 合同 = await db.entProjectContract.findMany({ where: { projectId: p.id, status: "生效" }, select: { currency: true } });
    const 币们 = [...new Set([p.contractCurrency, p.settleCurrency, ...合同.map((x) => x.currency)].filter((c): c is string => !!c && c !== 默认币种))];
    if (!币们.length) continue;
    出.外币单++;
    const 记录 = await db.projectNodeLog.findFirst({ where: { projectId: p.id, toPhase: "订单" }, orderBy: { at: "asc" }, select: { at: true } });
    const 日 = 记录 ? dayjs(记录.at).format("YYYY-MM-DD") : null;
    if (!日) 出.没有赢单日++;
    for (const c of 币们) {
      const 格 = (出.按币种[c] ??= { 单数: 0, ...(取 ? { 能取到: 0, 取不到: 0 } : {}) });
      格.单数++;
      if (取 && 格.能取到 !== undefined && 格.取不到 !== undefined) { if (日 && (await 取(c, 日))) 格.能取到++; else 格.取不到++; }
    }
  }
  return 出;
}
