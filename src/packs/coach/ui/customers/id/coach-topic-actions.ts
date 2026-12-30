"use server";

/**
 * 教练主题的动作（11-17，销售教练角色 PR2）：发起、回复、关闭、系统管理员软删、回复上的认可和改句（T-0664）。
 * 判定、落库、通知都在 packs/coach/lib/coach-topic-db.ts（判定在 coach-topic.ts），这里只认人、兜错。
 * 填写人 = 当前登录的人（Q5）：发起只收标题和内容，传来的别的字段（authorId 之类）一概不认。
 */
import { requireUser } from "@/lib/auth";
import { 不在了 } from "@/lib/not-there";
import { 发主题, 回复主题, 关闭主题, 删主题, 认可回复, 撤回认可, 改一句 } from "@/packs/coach/lib/coach-topic-db";
import { 包没装 } from "@/lib/packs-off";

type 结果 = { ok: true } | { ok: false; error: string };

export async function 发主题动作(projectId: string, 输入: { title?: unknown; body?: unknown }): Promise<结果> {
  if (包没装("教练")) return { ok: false, error: "这个版本没有开通教练" };
  try {
    const me = await requireUser();
    // 只取这两格：填写人不从前端来
    const r = await 发主题(me, projectId, { title: 输入?.title, body: 输入?.body });
    return r.ok ? { ok: true } : r;
  } catch (e) {
    return 不在了(e);
  }
}

export async function 回复主题动作(topicId: string, body: unknown): Promise<结果 & { 提示?: string }> {
  if (包没装("教练")) return { ok: false, error: "这个版本没有开通教练" };
  try {
    const r = await 回复主题(await requireUser(), topicId, body);
    return r.ok ? { ok: true, 提示: r.提示 } : r;
  } catch (e) {
    return 不在了(e);
  }
}

export async function 关闭主题动作(topicId: string): Promise<结果> {
  if (包没装("教练")) return { ok: false, error: "这个版本没有开通教练" };
  try {
    return await 关闭主题(await requireUser(), topicId);
  } catch (e) {
    return 不在了(e);
  }
}

export async function 删主题动作(topicId: string): Promise<结果> {
  if (包没装("教练")) return { ok: false, error: "这个版本没有开通教练" };
  try {
    return await 删主题(await requireUser(), topicId);
  } catch (e) {
    return 不在了(e);
  }
}

export async function 认可回复动作(replyId: string): Promise<结果> {
  if (包没装("教练")) return { ok: false, error: "这个版本没有开通教练" };
  try {
    return await 认可回复(await requireUser(), replyId);
  } catch (e) {
    return 不在了(e);
  }
}

export async function 撤回认可动作(replyId: string): Promise<结果> {
  if (包没装("教练")) return { ok: false, error: "这个版本没有开通教练" };
  try {
    return await 撤回认可(await requireUser(), replyId);
  } catch (e) {
    return 不在了(e);
  }
}

export async function 改一句动作(replyId: string, 第几句: unknown, 原句: unknown, 改后: unknown): Promise<结果> {
  if (包没装("教练")) return { ok: false, error: "这个版本没有开通教练" };
  try {
    return await 改一句(await requireUser(), replyId, 第几句, 原句, 改后);
  } catch (e) {
    return 不在了(e);
  }
}
