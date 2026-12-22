"use server";

/** 设置 → 功能使用情况（lib/enterprise/use-count-report.ts）：只读，谁能看（只有系统管理员）在数据层按登录的人重新判；前端只传看几周 */
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { 读功能使用 } from "@/lib/enterprise/use-count-report";

export async function 查功能使用(周数: number) {
  const me = await requireUser();
  return 读功能使用(prisma, me, 周数);
}
