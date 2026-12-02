import { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";

/** SQLite 单句最多 999 个参数；裸 SQL 的 IN 里 Prisma 不会拆批，这里 500 个一段 */
export const 退回计数每段 = 500;

/**
 * 企业版统一公海（P7，迁移 080）：每位客户累计主动退回几次。加 = 1 放进公海 +1，−1 撤销放进（不到 0）。
 * 走裸 SQL：只是个计数，不该顶掉 updatedAt。ids 分段放进同一个事务，每段一句，任何一段失败整体回滚
 */
export async function 记退回计数(ids: string[], 加: 1 | -1): Promise<void> {
  if (!ids.length) return;
  const 句们: Prisma.PrismaPromise<number>[] = [];
  for (let i = 0; i < ids.length; i += 退回计数每段) {
    const 段 = ids.slice(i, i + 退回计数每段);
    句们.push(prisma.$executeRaw(加 === 1
      ? Prisma.sql`UPDATE "Customer" SET "poolReturns" = "poolReturns" + 1 WHERE "id" IN (${Prisma.join(段)})`
      : Prisma.sql`UPDATE "Customer" SET "poolReturns" = MAX(0, "poolReturns" - 1) WHERE "id" IN (${Prisma.join(段)})`));
  }
  await prisma.$transaction(句们);
}
