/**
 * 批量改跟进状态的读 / 写（customers/actions.ts bulkFollowStatus 用）：ids 可以是跨页全选来的上千位，
 * 带 `followStatus: { not }` 的 where Prisma 不拆批（P2029，短板 9 单 A），所以都走 sql-chunk 分段，依次跑、不并发。
 * 走调用方当前的 prisma（带可见范围限定）：看不到的客户本来就查不到，同原写法。
 * 写这一步放进同一个事务（中途哪一段失败，前面段的也回滚、一条都不改；超时 60 秒同撤销改负责人那一侧）：
 * 限定层在交互式事务的 tx 上照样生效（$extends 的 query 钩子跟着 tx；tests/ent-sql-chunk-9a.test.ts 有销售 tx 里改别人的客户 = 0 的用例钉住），
 * 所以 tx 里的 where 仍是「要改的 id + not 条件」再并上可见范围；权限（改客户挡、虚线只读、字段权限）在调用方事务外已判完。
 * 读（原值、已是几位）留在事务外：SQLite 只有一条连接，事务里不另读。审计由调用方在事务成功返回后记一次。
 */
import { prisma } from "@/lib/prisma";
import { 分段查, 分段写 } from "@/lib/sql-chunk";

/** 写事务超时：上千位分段写给 60 秒（默认 5 秒不够） */
const 事务超时 = 60_000;

export type 改前原值 = { id: string; followStatus: string };

/** 已经是这个状态的位数、要改的那几位（含原值，给撤销用）、实际改了几位 */
export async function 查并改跟进状态(ids: readonly string[], followStatus: string): Promise<{ already: number; 要改的: 改前原值[]; count: number }> {
  const 们 = [...new Set(ids)];
  const already = (await 分段写(们, async (段) => ({ count: await prisma.customer.count({ where: { id: { in: 段 }, followStatus } }) }))).count;
  const 要改的 = await 分段查(们, (段) => prisma.customer.findMany({ where: { id: { in: 段 }, followStatus: { not: followStatus } }, select: { id: true, followStatus: true } }));
  const { count } = await prisma.$transaction(
    (tx) => 分段写(要改的.map((c) => c.id), (段) => tx.customer.updateMany({ where: { id: { in: 段 }, followStatus: { not: followStatus } }, data: { followStatus } })),
    { timeout: 事务超时 },
  );
  return { already, 要改的, count };
}
