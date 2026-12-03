"use server";

import { requireUser } from "@/lib/auth";
import { 复盘卡已开通, 生成项目复盘卡, type 复盘结果 } from "@/lib/project/review-card";

/**
 * 项目一键 AI 复盘卡（排期 4.5，P2-L1l）。只读、不写业务表、不接任何界面入口（界面归 L4）。
 *
 * 能力判断已统一收进 生成项目复盘卡 / 复盘卡已开通（合并 L3 的 capability.ts 后统一换成 能力('review-card')），
 * 这里在调入前仍先拦一道，保持无授权时直接返回未开通。
 */
export async function 项目复盘卡Action(projectId: string): Promise<复盘结果> {
  const me = await requireUser();
  if (!复盘卡已开通()) return { ok: false, error: "项目复盘卡暂未开通" };
  return 生成项目复盘卡(String(projectId ?? ""), me.id);
}
