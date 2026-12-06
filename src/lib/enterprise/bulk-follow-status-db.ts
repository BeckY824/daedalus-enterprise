/**
 * 批量改跟进状态的读 / 写（customers/actions.ts bulkFollowStatus 用）：ids 可以是跨页全选来的上千位，
 * 带 `followStatus: { not }` 的 where Prisma 不拆批（P2029，短板 9 单 A），所以都走 sql-chunk 分段，依次跑、不并发。
 * 走调用方当前的 prisma（带可见范围限定）：看不到的客户本来就查不到，同原写法。
 */
import { prisma } from "@/lib/prisma";
import { 分段查, 分段写 } from "@/lib/sql-chunk";

export type 改前原值 = { id: string; followStatus: string };

/** 已经是这个状态的位数、要改的那几位（含原值，给撤销用）、实际改了几位 */
export async function 查并改跟进状态(ids: readonly string[], followStatus: string): Promise<{ already: number; 要改的: 改前原值[]; count: number }> {
  const 们 = [...new Set(ids)];
  const already = (await 分段写(们, async (段) => ({ count: await prisma.customer.count({ where: { id: { in: 段 }, followStatus } }) }))).count;
  const 要改的 = await 分段查(们, (段) => prisma.customer.findMany({ where: { id: { in: 段 }, followStatus: { not: followStatus } }, select: { id: true, followStatus: true } }));
  const { count } = await 分段写(要改的.map((c) => c.id), (段) => prisma.customer.updateMany({ where: { id: { in: 段 }, followStatus: { not: followStatus } }, data: { followStatus } }));
  return { already, 要改的, count };
}
