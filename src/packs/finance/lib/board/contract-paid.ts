/** T-1440 结算比合同少、客户按合同付足：账上的「多收」里这一部分不是客户多付。只用来写话，不改账、不拦退款 */
import { 读应收 } from "@/packs/finance/lib/board/stage-receivable"; import { 事务里读 } from "@/lib/pack-read";
import { 读钱, 老单吗 } from "@/packs/finance/lib/board/stage-db";
import { 元 } from "@/packs/finance/lib/board/money";
import { 已取消项目 } from "@/packs/finance/lib/board/refund-new";
import type { 包库型 } from "@/lib/pack-db";

/** 额 = 合同比结算多的那部分；还多 = 客户付的比合同还多 */
export type 付足 = { 额: number; 还多: boolean };

/** 按币种。老单分两份算的、平台单、取消或丢单的（核没核过都算）、合同不止一种币、结算和合同不是一种币的都没有 */
export async function 读合同付足(tx: 包库型<"财务">, projectId: string): Promise<Record<string, 付足>> {
  const 出: Record<string, 付足> = {};
  const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: projectId }, select: { result: true, exceptionCategoryId: true } });
  if (!p || 已取消项目(p)) return 出; // 这时退钱是因为取消，说「不是客户多付」会让人不敢退
  const 钱 = await 读钱(tx, projectId, await 老单吗(projectId));
  if (钱.分份 || 钱.应收?.来源 !== "结算") return 出;
  const 合 = await 读应收(tx, projectId, true);
  if (!合 || 合 === "平台单" || 合.行们?.length !== 1) return 出;
  for (const 结 of 钱.应收.行们) {
    const 合同 = 合.行们.find((x) => x.币种 === 结.币种)?.分 ?? 0;
    if (!(合同 > 结.分)) continue;
    const 和 = (们: readonly { 币种: string; 已确认: boolean; 金额分: number }[]) => 们.reduce((s, x) => s + (x.已确认 && x.币种 === 结.币种 ? x.金额分 : 0), 0);
    const 净 = 和(钱.到账们) - 和(钱.退款们);
    if (净 >= 合同) 出[结.币种] = { 额: 元(合同 - 结.分), 还多: 净 > 合同 };
  }
  return 出;
}
