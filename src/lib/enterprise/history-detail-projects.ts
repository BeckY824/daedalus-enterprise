import type { SessionUser } from "@/lib/auth";
import { 别线公海项目只给名 } from "@/lib/biz-core/pool-line-view";

/** 这批项目里能给变更明细的（去掉别线公海只给名的）：入口计数、同号录入、「为什么」、项目块同一把尺 */
export async function 给明细的项目(me: Pick<SessionUser, "id">, ids: readonly string[]): Promise<string[]> {
  const 只名 = await 别线公海项目只给名(me.id, ids);
  return ids.filter((id) => !只名.has(id));
}
