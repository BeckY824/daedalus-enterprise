"use server";

import { requireUser } from "@/lib/auth";
import { 取计划页属性, type 计划页属性 } from "./load";

/**
 * 客户页头「跟进计划」右侧抽屉的数据（UI-1208e B1）：和 /follow-ups/plans 整页同一份取数（load.ts），
 * 可见范围、权限、口径都不变；抽屉只看「我的」（同 ?scope=mine 进整页）。
 * 不叫 actions.ts：几个页面测试把 actions 整个换成桩。
 */
export async function 取抽屉计划(n?: string, 项目显?: Record<string, number>): Promise<计划页属性> {
  const me = await requireUser();
  return 取计划页属性(me, { scope: "mine", n }, 项目显);
}
