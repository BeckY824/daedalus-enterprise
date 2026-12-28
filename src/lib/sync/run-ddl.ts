import type { PrismaClient, Prisma } from "@/generated/prisma";

/** 一组 DDL 放进同一个事务执行；已经在事务里（传进来的是事务客户端）就直接按顺序执行，由外面那个事务管原子 */
export async function 一起执行(db: PrismaClient | Prisma.TransactionClient, 语句: string[]) {
  if (!("$transaction" in db)) {
    // 外面的事务已经占着库：这里不能排队，会和队里等库锁的那次互相等
    for (const sql of 语句) await db.$executeRawUnsafe(sql);
    return;
  }
  // 同一进程里的重装 / 卸载排队（T-1301）：两笔同时跑偶尔撞「trigger … already exists」。语句排到了才发
  const 这次 = 排队.then(() => db.$transaction(语句.map((sql) => db.$executeRawUnsafe(sql))));
  排队 = 这次.catch(() => {}); // 这次的失败只报给这次的调用方，后面排着的照常跑
  await 这次;
}

let 排队: Promise<unknown> = Promise.resolve();
