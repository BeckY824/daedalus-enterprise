"use server";
/**
 * 设置 →「能力打分」的服务器动作（二阶段 6.3 第四块）：认人以后调 packs/coach/lib/skill-score-db.ts，谁能改、功能开关、校验、审计都在那边判
 */
import { requireUser } from "@/lib/auth";
import { 读打分设置 as 读, 设打分开关 as 设开关, 设公司权重 as 设公司, 设个人权重 as 设个人, 设参与方 as 设参与, type 打分设置概况, type 参与基准 } from "@/packs/coach/lib/skill-score-db";
import type { 参与方, 权重 } from "@/packs/coach/lib/skill-score-rules";
import { 包停了, 包没装, 停用话 } from "@/lib/packs-off";

export async function 读打分设置(): Promise<打分设置概况 | null> {
  if (包没装("教练")) return null;
  return 读(await requireUser());
}
export async function 设打分开关(开: boolean) {
  if (包没装("教练")) return { ok: false as const, error: "这个版本没有开通教练" };
  if (包停了("教练")) return { ok: false as const, error: 停用话("教练") };
  return 设开关(await requireUser(), 开);
}
export async function 设打分公司权重(权重: 权重, 页面版本: number) {
  if (包没装("教练")) return { ok: false as const, error: "这个版本没有开通教练" };
  if (包停了("教练")) return { ok: false as const, error: 停用话("教练") };
  return 设公司(await requireUser(), 权重, 页面版本);
}
/** 权重 = null：撤掉这个人的单独一套 */
export async function 设打分个人权重(userId: string, 权重: 权重 | null, 页面版本: number) {
  if (包没装("教练")) return { ok: false as const, error: "这个版本没有开通教练" };
  if (包停了("教练")) return { ok: false as const, error: 停用话("教练") };
  return 设个人(await requireUser(), userId, 权重, 页面版本);
}
/** 基准 = 页面打开时拿到的 概况.参与基准，库里变了就拒 */
export async function 设打分参与方(参与: 参与方, 基准: 参与基准) {
  if (包没装("教练")) return { ok: false as const, error: "这个版本没有开通教练" };
  if (包停了("教练")) return { ok: false as const, error: 停用话("教练") };
  return 设参与(await requireUser(), 参与, 基准);
}
