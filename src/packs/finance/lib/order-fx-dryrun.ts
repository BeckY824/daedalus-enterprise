/**
 * 历史外币订单的赢单日汇率空跑（1217A-191）：只读、不写库、不落名单，只出笔数。赢单日 = 项目最近一次「进订单」节点记录的北京日（和读、补取同一口径；外币也和读同一口径，含合同没标币种退到项目币种），没有记录的单单独数「没有赢单日」。
 * 取汇率的函数由调用方给（脚本传真接口、测试传假的）；不给 = 只数外币单、不探汇率。输出里没有名称、号码、金额。
 */
import type { 包库型 } from "@/lib/pack-db"; import { 事务里读 } from "@/lib/pack-read";
import { 外币们, 赢单日 } from "@/packs/finance/lib/order-fx-db";

export type 空跑结果 = { 外币单: number; 没有赢单日: number; 按币种: Record<string, { 单数: number; 能取到?: number; 取不到?: number }> };
export type 取汇率 = (currency: string, day: string) => Promise<boolean>;

export async function 空跑赢单汇率(db: Pick<包库型<"财务">, "project" | "projectNodeLog" | "entProjectContract">, 取?: 取汇率): Promise<空跑结果> {
  const 们 = await 事务里读("财务", "项目", db).project.findMany({ where: { phase: "订单", deletedAt: null }, select: { id: true } });
  const 出: 空跑结果 = { 外币单: 0, 没有赢单日: 0, 按币种: {} };
  for (const p of 们) {
    const 币们 = await 外币们(db, p.id);
    if (!币们.length) continue;
    出.外币单++;
    const 日 = await 赢单日(db, p.id);
    if (!日) 出.没有赢单日++;
    for (const c of 币们) {
      const 格 = (出.按币种[c] ??= { 单数: 0, ...(取 ? { 能取到: 0, 取不到: 0 } : {}) });
      格.单数++;
      if (取 && 格.能取到 !== undefined && 格.取不到 !== undefined) { if (日 && (await 取(c, 日))) 格.能取到++; else 格.取不到++; }
    }
  }
  return 出;
}
