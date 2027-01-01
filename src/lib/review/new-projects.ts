import { 是补建, 是历史分析, 是仅记录用 } from "@/lib/project-core/system-created";

/** 「新建」要排掉的：补建、历史分析、还停在潜客培育的仅记录用。同 system-created.ts 不算补建 在内存里的样子 */
export function 不算新建(p: { creatorId?: string | null; importBatch?: string | null; source?: string | null; phase?: string | null; node?: string | null }): boolean {
  return 是补建(p) || 是历史分析(p) || 是仅记录用(p);
}

/**
 * 一段时间里新建的项目数。同 project-stats.ts 项目一段 的「新建」：
 * 先排 不算新建；只看某一个人时再丢掉公海里的（退回公海只进线索瀑布，不进新建）。
 */
export function 新建项目数(项目们: readonly (Parameters<typeof 不算新建>[0] & { pooledAt?: Date | null })[], 只看某人: boolean): number {
  return 项目们.filter((p) => !不算新建(p) && !(只看某人 && p.pooledAt)).length;
}
