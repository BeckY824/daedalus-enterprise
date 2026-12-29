"use server";
/**
 * 设置 → AI 接入 →「语音转文字」的服务器动作（11-22，录音点评 PR4）：认人以后调 lib/enterprise/recording/rec-asr-settings.ts。
 * 谁能改、切换视图只读、审计都在那边判；这里不收、不回任何密钥内容
 */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 读转写设置 as 读, 设录音点评开关 as 设开关, 设沟通录音开关 as 设沟通开关, 设沟通录音保留天 as 设保留天, 设大文件交法 as 设交法, 测转写连接 as 测, 重试转写失败 as 重试, type 转写设置概况 } from "@/lib/enterprise/recording/rec-asr-settings";

export async function 读转写设置(): Promise<转写设置概况 | { ok: false; status: 403; error: string } | null> {
  return 读(await requireUser());
}

export async function 设录音点评开关(开: boolean) {
  const r = await 设开关(await requireUser(), 开 === true);
  if (r.ok) revalidatePath("/", "layout");
  return r;
}

/** 沟通录音开关（T-0519）：关着时页面没有录音入口，已存的照常能听 */
export async function 设沟通录音开关(开: boolean) {
  const r = await 设沟通开关(await requireUser(), 开 === true);
  if (r.ok) revalidatePath("/", "layout");
  return r;
}

/** 会删到已存的声音又没带对 确认段数：不存，回 要删 几段 */
export async function 设沟通录音保留天(天: number, 确认段数?: number) {
  return 设保留天(await requireUser(), 天, 确认段数);
}

export async function 设大文件交法(交法: string) {
  return 设交法(await requireUser(), 交法);
}

export async function 测转写连接() {
  return 测(await requireUser());
}

export async function 重试转写失败() {
  return 重试(await requireUser());
}
