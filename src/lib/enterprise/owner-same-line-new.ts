/**
 * 新建时指定负责人的跨线判定（1212A-70）。
 * - 新建给别人：按表单选的客户业务线判（标「暂不分配」/ 没选 = 不拦）。
 * - 自己新建、自己负责的别线客户（销售建的客户标了别条线）：等 Even 回 E-1246（A 不能、B 能）才定；
 *   这里先留成一处入口 自建别线是否拦，默认 false = 不拦、现状不变；Even 回 A 时只改这一个常量并补用例，不用再找入口。
 */
import { 权限组织 } from "./org";
import { 同线话, 接手人的线 } from "./owner-same-line-core";

export const 自建别线要拦 = false;

export async function 新建跨线问题(我: string, 负责人: string, 表单线: string | null | undefined): Promise<string | null> {
  const org = await 权限组织();
  if (!org || (表单线 !== "内贸" && 表单线 !== "外贸")) return null;
  if (负责人 === 我 && !自建别线要拦) return null;
  return 同线话(表单线, 接手人的线(org, 负责人), "客户");
}
