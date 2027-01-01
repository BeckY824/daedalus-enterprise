/** 历史变更：项目自己在别线公海时只给名（T-0766，P-公海-21）。哪些项目给明细、客户页入口小方框的数，都从这里取 */
import type { SessionUser } from "@/lib/auth";
import { 别线公海项目只给名 } from "@/lib/enterprise/pool-line-view";
import { 历史变更摘要, 费用字段们of } from "./history-data";
import type { 历史摘要 } from "@/lib/biz-core/history-types";

/** 这批项目里能给变更明细的（去掉别线公海只给名的）：入口计数、同号录入、「为什么」、项目块同一把尺 */
export async function 给明细的项目(me: Pick<SessionUser, "id">, ids: readonly string[]): Promise<string[]> {
  const 只名 = await 别线公海项目只给名(me.id, ids);
  return ids.filter((id) => !只名.has(id));
}

/** 客户页入口小方框的摘要：条数、最近时刻不算只给名的项目，个数照数（弹窗里名字还在） */
export async function 历史入口摘要(me: SessionUser, customerId: string, ids: readonly string[], 钱ids: readonly string[]): Promise<历史摘要> {
  return { ...(await 历史变更摘要(customerId, await 给明细的项目(me, ids), 钱ids, await 费用字段们of(me))), 项目数: ids.length };
}
