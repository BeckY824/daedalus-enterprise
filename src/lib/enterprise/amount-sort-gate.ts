import { 字段权限of } from "./field-perm";

/**
 * 按金额排序的闸（T-0158）：金额字段对这个人是「藏」的，列里看不到金额，就不许按金额排——
 * 否则改地址栏 sort=amount-desc 能从顺序里猜出金额大小。
 * 规则没开 / 没登录 = 全能看（和 字段权限of 一样）。
 */
export async function 金额能排(userId: string): Promise<boolean> {
  return (await 字段权限of(userId))("商机金额") !== "藏";
}
