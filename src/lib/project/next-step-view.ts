import { 公海文字打码, 在公海的客户们 } from "@/lib/biz-core/phone-mask";
import { 抹金额 } from "@/lib/ai-card-money";
import { 客户材料金额遮 } from "./customer-money-mask";
import { 教练文字打码法 } from "@/lib/biz-core/name-mask";

/** 现有那件的事给人看的样子：公海打码；教练看别人的打手写号码；不能看金额的人遮金额。卡上标记、退回和回执同一个口径 */
export async function 下一步给看(me: { id: string; name: string; role: string }, customerId: string, projectId: string, 事: string): Promise<string> {
  if (!事) return "";
  const 金额遮 = await 客户材料金额遮(me, customerId, [], [projectId]);
  const 码 = (await 在公海的客户们([customerId])).has(customerId);
  const 教练码 = await 教练文字打码法([事], me.id);
  return 教练码(公海文字打码(金额遮 ? 抹金额(事) : 事, 码), customerId);
}
