/**
 * list_channels 的「这条链的签约额」在项目模式下的取数（T-0703 审修）。
 * 项目模式（企业版只用项目）合同的老入口已关，Contract 表里没有新钱；渠道页的「累计成交」按订单阶段的项目算（channel-stats.ts）。
 * 这里直接调渠道页同一个取数函数（读渠道统计，同「按组织看客户」的可见范围），不另写一套，AI 报的数和渠道页对得上。
 */
import { 读渠道统计 } from "@/lib/enterprise/channel-stats-db";
import { 企业版只用项目 } from "@/lib/enterprise/project-only";
import type { 币种合计 } from "@/lib/currency";

type 渠道 = { id: string; createdAt: Date; endDate: Date | null };
type 汇总 = Record<string, { chainMoney: 币种合计[] }>;

/** 企业版 + 项目模式（企业版只用项目）下把汇总里各渠道的签约额换成渠道页的累计成交（只换传进来的这些渠道；不是项目模式原样不动） */
export async function 签约额换成订单成交(汇总: 汇总, 渠道们: 渠道[], userId: string): Promise<void> {
  if (渠道们.length === 0 || !(await 企业版只用项目())) return;
  const 统 = await 读渠道统计(渠道们, new Date(), { id: userId });
  for (const c of 渠道们) if (汇总[c.id]) 汇总[c.id].chainMoney = 统[c.id]?.累计成交 ?? [];
}
