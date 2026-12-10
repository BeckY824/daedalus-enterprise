"use server";

/** 设置 → 附件占比（lib/enterprise/attach-usage.ts）：只读，谁能看（开关开着 + 系统管理员）在数据层按登录的人重新判，无入参 */
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { 读附件占比 } from "@/lib/enterprise/attach-usage";

export async function 查附件占比() {
  const me = await requireUser();
  return 读附件占比(prisma, me);
}
