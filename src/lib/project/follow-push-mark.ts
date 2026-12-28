/**
 * T-0814：保存沟通的那笔事务里按必填推了一格，记下来（和推进同成同败），这条沟通后面的自动填 / 确认不再推第二格。
 * 只算「推过」、不算「填过」（认记号在 follow-autofill-mark.ts 有记号）。单独一个文件：lib/project/db.ts 要引它，不能绕回画像那一串
 */
import type { Prisma } from "@/generated/prisma";
import { 企业版 } from "@/lib/enterprise/switch";

export const 推记号 = "ai_profile_push";

/** 沟通不是记在这个项目上的不记（客户页连带推的别的项目） */
export async function 记推记号(tx: Prisma.TransactionClient, me: { id: string; name?: string }, followUpId: string, projectId: string): Promise<void> {
  if (!企业版()) return;
  const 沟通 = await tx.followUp.findFirst({ where: { id: followUpId, projectNode: { projectId } }, select: { id: true } });
  if (!沟通) return;
  const 名 = me.name ?? (await tx.user.findUnique({ where: { id: me.id }, select: { name: true } }))?.name ?? "";
  await tx.auditLog.create({
    data: { userId: me.id, userName: 名, action: 推记号, entity: "FollowUp", entityId: followUpId, summary: "记沟通后项目按必填推进了一格", detail: JSON.stringify({ 项目: projectId, 推: true }) },
  });
}
