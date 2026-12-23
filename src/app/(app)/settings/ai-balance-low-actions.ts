"use server";

/**
 * 设置 → AI 接入「余额低于多少时提醒」（T-0925）：只有能管设置的系统管理员看得见、改得了；只读管理员也看不到。
 * 存取、留痕、怎么查在 lib/enterprise/ai-balance-low.ts。
 */
import { requireUser } from "@/lib/auth";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能改后台设置 } from "@/lib/enterprise/permissions";
import { 读余额提醒, 改提醒线, 规整提醒线, type 余额提醒现状 } from "@/lib/enterprise/ai-balance-low";

export async function 读余额提醒Action(): Promise<余额提醒现状 | null> {
  const me = await requireUser();
  const org = await 权限组织(); // 非企业版是 null：没有这一项
  return org && 能改后台设置(me, org) ? 读余额提醒() : null;
}

export async function 设余额提醒Action(值: number | null): Promise<{ ok: true } | { ok: false; error: string }> {
  const me = await requireUser();
  const org = await 权限组织();
  if (!org || !能改后台设置(me, org)) return { ok: false, error: "只有系统管理员能改余额提醒" };
  const 线 = 规整提醒线(值);
  if (线 === "非法") return { ok: false, error: "要填正整数，留空表示不提醒" };
  await 改提醒线({ id: me.id, name: me.name }, 线);
  return { ok: true };
}
