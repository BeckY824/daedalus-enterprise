/**
 * 沟通录音（T-0519）跟着沟通彻底删：沟通真删之后（回收站彻底删除、到期自动清、卡片撤销），挂在上面的录音同一事务标已删，文件由 清理一轮 删。
 * 只进回收站的沟通行还在，不会碰到；恢复后录音照旧能听。单独一个文件：soft-delete.ts 引它，不能带进录音那一串依赖。
 */
import type { Prisma } from "@/generated/prisma";

export async function 标没主的沟通录音(tx: Pick<Prisma.TransactionClient, "$executeRaw">, 此刻: Date = new Date()): Promise<number> {
  return tx.$executeRaw`UPDATE "EntCoachRecording" SET "deletedAt" = ${此刻} WHERE "purpose" = '沟通' AND "deletedAt" IS NULL AND "followUpId" IS NOT NULL AND "followUpId" NOT IN (SELECT "id" FROM "FollowUp")`;
}
