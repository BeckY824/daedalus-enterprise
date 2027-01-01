/** 从 lib/project/process-note 拆出来、企业版也要用的那几个：只靠底层，说明见原文件 */
import type { Prisma } from "@/generated/prisma";
import { 默认进程类型 } from "@/lib/project-core/process-note-words";

/** 建项目带的那句话没有对接联系人（T-0727）：和建项目同一笔事务记成「下一步」进程。能不能建由建项目那一关管，这里不另判 */
export async function 建时记进程(tx: Pick<Prisma.TransactionClient, "entProjectNote">, x: { projectId: string; node: string; ownerId: string; content: string; occurredAt: Date }): Promise<void> {
  await tx.entProjectNote.create({ data: { ...x, kind: 默认进程类型 } });
}
