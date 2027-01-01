"use server";
/**
 * 设置 →「销售管理工作台」的服务器动作（二阶段 6.3）：认人以后调 packs/coach/lib/coach-desk-config.ts，谁能改、审计都在那边判
 */
import { requireUser } from "@/lib/auth";
import { 读教练台设置 as 读, 设教练台开关 as 设开关, 设触发配置 as 设配置, type 教练台设置概况 } from "@/packs/coach/lib/coach-desk-config";
import type { 触发配置 } from "@/packs/coach/lib/coach-desk-rules";
import { 包停了, 包没装, 停用话 } from "@/lib/packs-off";

export async function 读教练台设置(): Promise<教练台设置概况 | null> {
  if (包没装("教练")) return null;
  return 读(await requireUser());
}
export async function 设教练台开关(开: boolean) {
  if (包没装("教练")) return { ok: false as const, error: "这个版本没有开通教练" };
  if (包停了("教练")) return { ok: false as const, error: 停用话("教练") };
  return 设开关(await requireUser(), 开);
}
export async function 设教练台触发(配置: 触发配置) {
  if (包没装("教练")) return { ok: false as const, error: "这个版本没有开通教练" };
  if (包停了("教练")) return { ok: false as const, error: 停用话("教练") };
  return 设配置(await requireUser(), 配置);
}
