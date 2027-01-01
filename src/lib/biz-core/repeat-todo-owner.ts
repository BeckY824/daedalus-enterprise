/**
 * 重复咨询待办跟着项目负责人走（T-1585）：负责人还没选「自己继续跟 / 邀请协同」项目就换了人，待办给新负责人，原来那位不再被催。
 * 到点时刻不动（E-850：最晚 90 分钟，从来咨询那刻算，不因换人重来）；下次提醒提到现在，钟上下一分钟新负责人就收得到；夜里换的留到免打扰结束那刻。
 * 和换负责人同一个事务里做：由 卡点随项目换人 / 它的整批版带着走，不另找入口
 */
import type { Prisma } from "@/generated/prisma";
import { 推出夜里 } from "@/lib/biz-core/repeat-todo-clock";

export async function 重复待办随项目换人(tx: Prisma.TransactionClient, projectId: Prisma.StringFilter | string, 新负责人: string): Promise<void> {
  await tx.entRepeatTodo.updateMany({ where: { projectId, status: "待选", ownerId: { not: 新负责人 } }, data: { ownerId: 新负责人, nextRemindAt: 推出夜里(new Date()) } });
}
