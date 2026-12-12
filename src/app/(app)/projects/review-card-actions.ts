"use server";

import { requireUser } from "@/lib/auth";
import { 新功能开着 } from "@/lib/capability";
import { 视图外部拒 } from "@/lib/enterprise/view-as";
import { 生成项目复盘卡, type 复盘结果 } from "@/lib/project/review-card";

/**
 * 项目一键 AI 复盘卡（排期 4.5，P2-L1l）。只读、不写业务表、不接任何界面入口（界面归 L4）。
 *
 * 能力判断：新功能开着("review-card")（企业版 + 授权含 * 或 review-card + 开关显式 true；c2 现状下没设 = 关）。
 */
export async function 项目复盘卡Action(projectId: string): Promise<复盘结果> {
  const me = await requireUser();
  if (!新功能开着("review-card")) return { ok: false, error: "项目复盘卡暂未开通" };
  // 切换视图期间不花钱调模型（同战前速览）
  const 拒 = await 视图外部拒();
  if (拒) return 拒;
  return 生成项目复盘卡(String(projectId ?? ""), me.id);
}
