"use server";
/**
 * 能力矩阵页的服务器动作（6.3 第四块第二段）：认人以后调 packs/coach/lib/skill-score-entry.ts，
 * 功能开关、切换视图、谁能给谁打、分数范围、留痕都在那边判
 */
import { 包停了, 包没装, 停用话 } from "@/lib/packs-off";
import { requireUser } from "@/lib/auth";
import { 提交分数 } from "@/packs/coach/lib/skill-score-entry";
import type { 五项分, 打分方 } from "@/packs/coach/lib/skill-score-rules";

export async function 提交能力分(被评人: string, 方: 打分方, 分: 五项分, 页面版本: number, 页面月: string) {
  if (包没装("教练")) return { ok: false as const, error: "这个版本没有开通教练" };
  if (包停了("教练")) return { ok: false as const, error: 停用话("教练") };
  return 提交分数(await requireUser(), { 被评人, 方, 分, 页面版本, 页面月 });
}
