import { 金额能按列排 } from "@/lib/project/sort-extra";

/**
 * 按金额排序的闸（T-0158，1214A-sort2 补全）：看不到某行金额的人不许按金额排——否则改地址栏 sort=amount-desc 能从顺序里猜出金额大小。
 * 看不到 = 字段权限「商机金额」是「藏」，或按行遮（创建人只读 / 公海里的 / 下级建的：市场管理、渠道运营、市场成员创建人）。
 * 规则没开 / 没登录 = 全能看（和 字段权限of 一样）。逻辑在 lib/project/sort-extra.ts（项目页、客户页共用同一个闸）。
 */
export async function 金额能排(userId: string): Promise<boolean> {
  return 金额能按列排(userId);
}
