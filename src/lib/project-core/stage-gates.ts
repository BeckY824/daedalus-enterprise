/** 从 lib/project/stage-gates 拆出来、企业版也要用的那几个：只靠底层，说明见原文件 */
import type { Prisma } from "@/generated/prisma";

/** 记下这条沟通的阶段（replied 11-05 起界面不再问，一律 false，列留着不删）；不是企业版不写 */
export async function 记沟通标记(tx: Prisma.TransactionClient, followUpId: string, projectId: string, phase: string, replied: boolean): Promise<void> {
  await tx.entFollowUpMark.create({ data: { followUpId, projectId, phase, replied } });
}
