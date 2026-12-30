"use server";
/**
 * 销售管理工作台的动作（6.3）：只有「发起教练主题」一个，复用教练主题的发起（packs/coach/lib/coach-topic-db.ts 发主题）：
 * 权限、冻结、输入上限、通知、审计都在那边判；这里先过功能开关，关着照样拒。填写人 = 当前登录人。
 */
import { 包没装 } from "@/lib/packs-off";
import { requireUser } from "@/lib/auth";
import { 不在了 } from "@/lib/not-there";
import { 教练台开着 } from "@/packs/coach/lib/coach-desk-config";
import { 发主题 } from "@/packs/coach/lib/coach-topic-db";

type 结果 = { ok: true } | { ok: false; error: string };

export async function 工作台发主题(projectId: string, 输入: { title?: unknown; body?: unknown }): Promise<结果> {
  if (包没装("教练")) return { ok: false as const, error: "这个版本没有开通教练" };
  try {
    const me = await requireUser();
    if (!(await 教练台开着())) return { ok: false, error: "销售管理工作台没有开" };
    const r = await 发主题(me, projectId, { title: 输入?.title, body: 输入?.body });
    return r.ok ? { ok: true } : r;
  } catch (e) {
    return 不在了(e);
  }
}
