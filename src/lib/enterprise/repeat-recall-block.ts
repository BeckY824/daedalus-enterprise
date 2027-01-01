/**
 * 重复咨询触发收回公海之前的硬拦（只读，T-1468 从 pool-actions.ts 搬出）：真收回（重复咨询收回公海）和预告（沉睡会收回）共用一处，免得说一套做一套。
 * 回拦下的那句话；null = 收得回
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 能进公海的阶段 } from "@/lib/project-core/db";
import { 项目不在公海 } from "@/lib/project-core/pool-cond";
import { 客户验证中不能放公海 } from "@/lib/project-core/lead-verify-guard";
import { 有同事在推的客户 } from "@/lib/biz-core/colleague-projects";
import { 交接中的客户 } from "@/lib/biz-core/handover-db";

export async function 重复咨询收回拦(c: { id: string; salesOwnerId: string }): Promise<string | null> {
  const 在推们 = await 看全部(() => prisma.project.findMany({ where: { customerId: c.id, ...项目不在公海, result: null, deletedAt: null }, select: { phase: true }, take: 200 }));
  if (在推们.some((x) => !(能进公海的阶段 as readonly string[]).includes(x.phase))) return "名下有订单阶段的项目，不能收回公海";
  if ((await 看全部(() => 交接中的客户([c.id]))).size) return "客户正在移交，不能收回公海";
  if ((await 看全部(() => 客户验证中不能放公海(prisma, [c.id]))).size) return "名下有线索在验证中，不能收回公海";
  // 同事（负责人不是客户负责人）名下有在推项目：同手动放回，不能连同事的项目一起收进公海
  if ((await 看全部(() => 有同事在推的客户(prisma, [{ id: c.id, salesOwnerId: c.salesOwnerId }]))).size) return "名下有同事在推的项目，不能收回公海";
  return null;
}
