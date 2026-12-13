"use server";

import { requireUser } from "@/lib/auth";
import { 新功能开着 } from "@/lib/capability";
import { 视图外部拒 } from "@/lib/enterprise/view-as";
import { 生成战前速览, type 战前速览入参, type 战前速览回执 } from "@/lib/agent/prebrief";

/**
 * 战前速览入口。界面入口是项目详情上进行中项目的「战前速览」（projects/[id]/AiCardEntry.tsx，摆不摆由 load.ts 的 AI卡入口 与本动作同一判断算好）。
 * 能力判断：新功能开着("prebrief")（企业版 + 授权含 * 或 prebrief + 开关显式 true；没设 = 关，不调模型、不碰账本）。
 * 权限和计量都在 lib 里：看不到的客户 / 项目拒；花钱前两道闸（AI 没配置先拒不扣次数、在途去重、每人每日次数）；计量模式扣点、非计量不碰账本。
 */
export async function generatePrebrief(input: 战前速览入参): Promise<战前速览回执> {
  const user = await requireUser();
  if (!新功能开着("prebrief")) return { ok: false, error: "该功能暂未开放" };
  const 拒 = await 视图外部拒();
  if (拒) return 拒;
  return 生成战前速览(input, user.id);
}
