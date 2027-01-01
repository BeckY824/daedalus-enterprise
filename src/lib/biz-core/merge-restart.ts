/** 跨负责人项目合并申请的状态，和申请结束后计时重新起算的时刻（从 project-merge-request 拆出来）：超时链、线索验证共用 */
import type { PrismaClient, Prisma } from "@/generated/prisma";
import { 分段查 } from "@/lib/sql-chunk";

type 库 = PrismaClient | Prisma.TransactionClient;

export const 跨并状态 = { 待确认: "待确认", 执行中: "执行中", 已合并: "已合并", 已拒绝: "已拒绝", 已失效: "已失效", 已撤回: "已撤回" } as const;

/** 申请结束（失效 / 拒绝 / 撤回；已合并的被并项目已结束，不用）后重新起算的时刻：每个项目最近一张结束申请的 endedAt */
export async function 跨并重新起算时刻们(db: Pick<库, "entProjectMergeRequest">, ids: readonly string[]): Promise<Map<string, Date>> {
  const 出 = new Map<string, Date>();
  if (!ids.length) return 出;
  // 同上：每段 400，重复的申请取最近 endedAt，不受影响
  const 行 = await 分段查([...ids], (段) => db.entProjectMergeRequest.findMany({ where: { OR: [{ fromProjectId: { in: 段 } }, { intoProjectId: { in: 段 } }], status: { in: [跨并状态.已失效, 跨并状态.已拒绝, 跨并状态.已撤回] }, endedAt: { not: null } }, select: { fromProjectId: true, intoProjectId: true, endedAt: true } }), { 每段: 400 });
  const 要 = new Set(ids);
  for (const x of 行) {
    const t = x.endedAt!;
    for (const id of [x.fromProjectId, x.intoProjectId]) {
      if (!要.has(id)) continue;
      const 旧 = 出.get(id);
      if (!旧 || 旧.getTime() < t.getTime()) 出.set(id, t);
    }
  }
  return 出;
}
