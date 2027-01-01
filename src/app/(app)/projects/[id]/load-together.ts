import { prisma } from "@/lib/prisma";
import { 系统 } from "@/lib/project-core/timeout";
import { 不算接手的字们 } from "@/lib/project-core/timeout";
import { 有收回痕SQL } from "@/lib/enterprise/return-cooldown-db";

// 项目详情里互不相干的几段一起发、等一次（T-0747）。名字和取法写在一处，不靠数组下标对位。
// 每段包一层 async：哪段出错都交给 Promise.all 接住、照样抛给页面，别的段随后失败也有人接
export async function 一起取<T extends Record<string, () => unknown>>(段们: T): Promise<{ [K in keyof T]: Awaited<ReturnType<T[K]>> }> {
  const 结果 = await Promise.all(Object.entries(段们).map(async ([名, 取]) => [名, await 取()] as const));
  return Object.fromEntries(结果) as { [K in keyof T]: Awaited<ReturnType<T[K]>> };
}

/**
 * 不取留痕（客户详情嵌入、右栏不摆「项目进程变更」卡，11-24 挪进「历史变更」弹窗）：那 200 条节点记录不取，
 * 换成一句 SQL 只数条数（删前清点）、取最近一条不是超时自动转的时刻（超时回收起点，同 是超时自动转痕 / 算回收起点的留痕）
 */
export async function 留痕概况(projectId: string, meId: string): Promise<{ 条数: number; 回收起点留痕: Date | undefined; /** 这个项目、挂着的沟通记在的客户，没有从我手里收回过（T-0804） */ 没收回: boolean }> {
  const 原因 = `COALESCE(l."reason", '')`;
  const [r] = await prisma.$queryRawUnsafe<{ n: bigint | number; t: bigint | number | string | null; h: unknown }[]>(
    `SELECT COUNT(*) AS n, MAX(CASE WHEN NOT (l."kind" = 'transfer' AND l."userId" = ? AND (${不算接手的字们.map(() => `instr(${原因}, ?) > 0`).join(" OR ")})) THEN l."at" END) AS t, ${有收回痕SQL(`SELECT f."customerId" FROM "FollowUpProject" lk JOIN "FollowUp" f ON f.id = lk."followUpId" WHERE lk."projectId" = ?`, "SELECT ?")} AS h
     FROM "ProjectNodeLog" l WHERE l."projectId" = ?`,
    系统.id, ...不算接手的字们, projectId, meId, projectId, meId, projectId,
  );
  const t = r?.t == null ? undefined : typeof r.t === "string" && !/^\d+$/.test(r.t) ? new Date(r.t) : new Date(Number(r.t));
  return { 条数: Number(r?.n ?? 0), 回收起点留痕: t, 没收回: Number(r?.h ?? 1) === 0 };
}
