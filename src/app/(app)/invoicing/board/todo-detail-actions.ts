"use server";
/** 财务待办右侧面板的只读动作（T-1077）。权限在读法里判 */
import { requireUser } from "@/lib/auth";
import { 不在了 } from "@/lib/not-there";
import { 读待办详情, type 面板类 } from "@/lib/project/finance-board/todo-detail";

export async function 读待办详情Action(类: 面板类, id: string) {
  try { return await 读待办详情(await requireUser(), 类, id); } catch (e) { return 不在了(e); }
}
