/**
 * T-0642：list_channels 的「各渠道签约额」。企业版只用项目时合同表是空的，签约额只能按项目签约口径算，
 * 和 query_metric（contract_amount 按渠道）走同一个取数函数 runQuery、同一组入参（含「只因创建人看得到」遮金额），一处判。
 * 要「按签约排」时必须先在服务端聚合全部渠道再排序截取，不能先按建档时间截 50 个再算（实操 3703：17 个有签约渠道漏了 8 个）。
 */
import type { BusinessConfig } from "../business-config";
import { runQuery } from "../report-run";
import { 开AI口 } from "../enterprise/pool-line-gate";
import { 仅创建人ids } from "../project/list";
import { 合计文字 } from "../currency";
import { 已转行键 } from "../project/sign-stats-db";

export type 渠道币额 = { 币种: string; 合计: number };

/** 渠道 id → 各币种签约额（两位小数、按币种分开不换汇）。没有签约的渠道不在表里 */
export async function 项目渠道签约表(b: BusinessConfig, userId: string): Promise<Map<string, 渠道币额[]>> {
  const 口 = await 开AI口(userId); // 别线公海项目的签约不算进渠道（T-0803）
  const rows = await runQuery({ metric: "contract_amount", groupBy: "channel", from: null, to: null }, b, undefined, await 仅创建人ids({ id: userId }), undefined, true, 口.项目());
  const 表 = new Map<string, 渠道币额[]>();
  for (const r of rows) {
    const id = (r.key ?? "").split("|")[0];
    if (!id || id === 已转行键) continue; // 已转给同事的单不属于哪个渠道
    表.set(id, [...(表.get(id) ?? []), { 币种: r.currency ?? "CNY", 合计: Math.round(r.value * 100) / 100 }]);
  }
  return 表;
}

export const 币额文字 = (币们: 渠道币额[] | undefined) => (币们?.length ? 合计文字(币们) : 0);
/** 排序用的数：多币种不换汇，只把各币种数值相加当排序参考（同币种时就是金额本身） */
export const 币额排序数 = (币们: 渠道币额[] | undefined) => (币们 ?? []).reduce((s, x) => s + x.合计, 0);
