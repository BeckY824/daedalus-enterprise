"use server";

import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { 可选项目, 项目字, 有项目话, 看不到代号 } from "@/lib/enterprise/todo-project";

/** 建 / 改待办的框问：能选哪些项目、这一条现在挂的是什么。客户看不到 = 空 */
export async function 待办项目选项(customerId: string, 记录?: { 种: "task" | "plan"; id: string } | null): Promise<{ 可选: { id: string; 名: string }[]; 当前: { id: string; 名: string } | null }> {
  const me = await requireUser();
  const 空 = { 可选: [], 当前: null };
  if (typeof customerId !== "string" || !customerId || !(await prisma.customer.findFirst({ where: { id: customerId }, select: { id: true } }))) return 空;
  const 查 = { where: { id: String(记录?.id ?? ""), customerId }, select: { tagProjectId: true } } as const;
  const 原 = !记录 ? null : 记录.种 === "task" ? await prisma.task.findFirst(查) : await prisma.followPlan.findFirst(查);
  const 名 = await 项目字(me, customerId, 原?.tagProjectId);
  return { 可选: await 可选项目(me, customerId), 当前: 名 ? { id: 名 === 有项目话 ? 看不到代号 : 原!.tagProjectId!, 名 } : null };
}
