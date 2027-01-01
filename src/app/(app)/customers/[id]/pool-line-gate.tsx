import { redirect } from "next/navigation";
import type { SessionUser } from "@/lib/auth";
import { 别线公海客户们 } from "@/lib/biz-core/pool-line-view";
import { 我写的沟通 } from "@/lib/enterprise/pool-line-own-talk";
import { 只给名项目去 } from "../../projects/[id]/load";
import type { 通知参数 } from "@/lib/project/customer-detail-href";
import PoolLineReadonly from "@/components/customer/PoolLineReadonly";

/**
 * 客户页的别线公海一道（P-公海-21，E-881；T-0759）：带着 ?project= 来、那个项目该停在项目页的转过去（和 项目页去向 同一个判定，不来回跳；旧通知的 giveup、crec 跟着带）；
 * 客户在别线公海 = 整页只读，只给客户名和「我写的沟通」；别的 null，照常画客户页。开关「公海按业务线」关着不出东西
 */
export async function 别线客户页(me: SessionUser, customerId: string, 在公海: boolean, 名: string, 参: 通知参数 & { project?: string }) {
  const 去 = await 只给名项目去(me, customerId, 参.project, 参);
  if (去) redirect(去);
  if (!在公海 || !(await 别线公海客户们(me, [customerId], new Set([customerId]))).has(customerId)) return null;
  return <PoolLineReadonly 名={名} 客户id={customerId} 沟通={await 我写的沟通(me, { customerId })} />;
}
