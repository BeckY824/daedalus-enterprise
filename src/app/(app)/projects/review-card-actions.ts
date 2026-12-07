"use server";

import { requireUser } from "@/lib/auth";
import { 企业版 } from "@/lib/enterprise/switch";
import { 读授权 } from "@/lib/license";
import { 生成项目复盘卡, type 复盘结果 } from "@/lib/project/review-card";

/**
 * 项目一键 AI 复盘卡（排期 4.5，P2-L1l）。只读、不写业务表、不接任何界面入口（界面归 L4）。
 *
 * 能力判断：先用 企业版() 占位——合并后改 能力('review-card')，归新增（lib/capability.ts 由 L3 交）。
 * c2 现状下不可调用：c2 没有授权文件，占位期再加一道「授权有效且 启用功能 含 * 或 review-card」；
 * 换成 能力() 之后这道由注册表接管，删掉下面的 授权放行。
 */
function 授权放行(): boolean {
  const s = 读授权();
  return s.状态 === "有效" && (s.授权.启用功能.includes("*") || s.授权.启用功能.includes("review-card"));
}

export async function 项目复盘卡Action(projectId: string): Promise<复盘结果> {
  const me = await requireUser();
  if (!企业版() || !授权放行()) return { ok: false, error: "项目复盘卡暂未开通" };
  return 生成项目复盘卡(String(projectId ?? ""), me.id);
}
