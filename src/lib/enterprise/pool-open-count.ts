/**
 * 数据页「公海里还有 N 个」在「公海按业务线」开着、看的人限在某条线时的 N（T-0752）：和点进去的 /pool?open=1（unified-pool-db.ts 读公海页 的名单）
 * 用同一句 公海名单条件（里面是 非别线公海项目条件），数字等于落地页总数。
 * null = 不用另数（开关关着、系统管理员、没设线），调用方照旧用自己分组出来的数。
 * 数据页整段按未收窄范围算，落地页按名单收窄，这里跟落地页
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "../prisma";
import { 公海名单条件 } from "@/lib/biz-core/pool-list-cond";
import { 按名单收窄算 } from "@/lib/biz-core/coach-scope-stats";
import { 非别线公海项目条件 } from "@/lib/biz-core/pool-line-view";
import type { 谁 } from "@/lib/biz-core/permissions";

export async function 限线公海数(me: 谁 | undefined, 候选: Prisma.ProjectWhereInput): Promise<number | null> {
  if (!me || !(await 非别线公海项目条件(me))) return null;
  return 按名单收窄算(async () => prisma.project.count({ where: await 公海名单条件(me, 候选) }));
}
