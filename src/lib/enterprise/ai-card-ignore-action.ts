"use server";

import { requireUser } from "@/lib/auth";
import { 认卡号 } from "@/lib/enterprise/ai-card-once";
import { 记忽略 } from "@/lib/enterprise/ai-card-trace";

/** 首页卡片点了忽略：只给出卡留底记一笔（T-1672），不动任何业务数据 */
export async function 记AI卡忽略(卡号: string): Promise<void> {
  const me = await requireUser();
  const 号 = 认卡号(卡号);
  if (号 && !me.视图由) await 记忽略(me.id, 号);
}
