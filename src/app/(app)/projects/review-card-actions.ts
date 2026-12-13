"use server";

import { requireUser } from "@/lib/auth";
import { 新功能开着 } from "@/lib/capability";
import { 视图外部拒 } from "@/lib/enterprise/view-as";
import { 生成项目复盘卡, type 复盘结果 } from "@/lib/project/review-card";

/**
 * 项目一键 AI 复盘卡。只读、不写业务表；界面入口是项目详情上已结束项目的「AI 复盘」（[id]/AiCardEntry.tsx，摆不摆由 load.ts 的 AI卡入口 与本动作同一判断算好）。
 *
 * 能力判断：新功能开着("review-card")（企业版 + 授权含 * 或 review-card + 开关显式 true；没设 = 关）。
 * 花钱前两道闸在 lib 里（lib/enterprise/ai-card-gate.ts）：AI 没配置先拒（不扣次数）、同人同项目同种在途去重、每人每日两个动作合计 20 次；计量模式扣点，非计量不碰账本。
 */
export async function 项目复盘卡Action(projectId: string): Promise<复盘结果> {
  const me = await requireUser();
  if (!新功能开着("review-card")) return { ok: false, error: "项目复盘卡暂未开通" };
  // 切换视图期间不花钱调模型（同战前速览）
  const 拒 = await 视图外部拒();
  if (拒) return 拒;
  return 生成项目复盘卡(String(projectId ?? ""), me.id);
}
