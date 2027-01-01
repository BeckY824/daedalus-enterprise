/** 历史变更：项目自己在别线公海时只给名（T-0766，P-公海-21）。哪些项目给明细、客户页入口小方框的数，都从这里取 */
import type { SessionUser } from "@/lib/auth";
import { 给明细的项目 } from "@/lib/enterprise/history-detail-projects";
import { 历史变更摘要, 费用字段们of } from "./history-data";
import type { 历史摘要 } from "@/lib/biz-core/history-types";

/** 客户页入口小方框的摘要：条数、最近时刻不算只给名的项目，个数照数（弹窗里名字还在） */
export async function 历史入口摘要(me: SessionUser, customerId: string, ids: readonly string[], 钱ids: readonly string[]): Promise<历史摘要> {
  return { ...(await 历史变更摘要(customerId, await 给明细的项目(me, ids), 钱ids, await 费用字段们of(me))), 项目数: ids.length };
}
