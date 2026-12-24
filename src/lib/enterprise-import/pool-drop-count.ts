/** 企业版导入报告：导进来就会掉公海的有几个（从 report.ts 搬出来，行为不变） */
import { 不掉公海的状态, 公海截止 } from "@/lib/pool";
import type { 清洗结果 } from "./clean";

/**
 * 新建的客户里，按导进来的跟进记录算最后一次跟进已经早于公海截止的有几个（跟进状态是已签约 / 已流失的不算）。
 * 没有跟进记录的不算：导进来那天就是创建时间，要 N 天后才轮得到。连上已有客户的也不算：
 * 正式导入只会把最近跟进往后推，不会往前拉，那些客户掉不掉和这次导入无关
 */
export function 会掉公海(结果: 清洗结果, 天数: number): number {
  const 截止 = 公海截止(天数).getTime();
  const 最近 = new Map<string, number>();
  for (const w of 结果.待写) {
    if (w.实体 !== "followup" || !w.父客户 || !("外部ID" in w.父客户) || typeof w.值.occurredAt !== "string") continue;
    const t = Date.parse(w.值.occurredAt);
    if (Number.isFinite(t) && t > (最近.get(w.父客户.外部ID) ?? -Infinity)) 最近.set(w.父客户.外部ID, t);
  }
  let n = 0;
  for (const w of 结果.待写) {
    if (w.实体 !== "customer" || w.并入 || w.目标) continue;
    if (不掉公海的状态.includes(String(w.值.followStatus ?? ""))) continue;
    const t = 最近.get(w.外部ID);
    if (t !== undefined && t < 截止) n++;
  }
  return n;
}
