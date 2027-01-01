/** 客户页沟通汇总（customer-follow-feed.ts）里直接写 SQL 的那一句 */
import { prisma } from "@/lib/prisma";
import { 有收回痕SQL } from "@/lib/biz-core/return-cooldown-db";

/**
 * 挂在这些项目上的跟进记在哪几位客户名下（去重）。从 FollowUpProject 出发走 projectId 索引、再按主键连跟进，只碰这几个项目的那几条。
 * 给了 问 就在同一句里顺带问：这位客户、上面那几位客户、问.项目 上有没有从 问.人 手里收回的留痕（没收回 = 确定没有；没问 = false）
 */
export async function 挂项目的客户们(ids: string[], 问: { 人: string; 客户: string; 项目: string[] } | null): Promise<{ 客户们: string[]; 没收回: boolean }> {
  const 客户SQL = `SELECT f."customerId" AS c FROM "FollowUpProject" lk CROSS JOIN "FollowUp" f WHERE f.id = lk."followUpId" AND lk."projectId" IN (SELECT value FROM json_each(?))`;
  const 挂 = JSON.stringify(ids);
  const rows = await prisma.$queryRawUnsafe<{ c: string | null }[]>(
    `${客户SQL.replace("SELECT", "SELECT DISTINCT")}${问 ? ` UNION ALL SELECT NULL WHERE ${有收回痕SQL(`SELECT ? UNION ALL ${客户SQL}`, "SELECT value FROM json_each(?)")}` : ""}`,
    挂, ...(问 ? [问.客户, 挂, 问.人, JSON.stringify(问.项目), 问.人] : []),
  );
  return { 客户们: rows.flatMap((r) => (r.c === null ? [] : [r.c])), 没收回: !!问 && !rows.some((r) => r.c === null) };
}
