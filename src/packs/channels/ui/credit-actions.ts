"use server";

import { requireUser } from "@/lib/auth";
import { 包没装 } from "@/lib/packs-off";
import { 能看归属名单 } from "@/packs/channels/lib/credit-access";
import { 读归属显示名单, type 归属显示行 } from "@/packs/channels/lib/credit-list";

export type 归属名单结果 = { ok: true; 行: 归属显示行[] } | { ok: false; error: string };

export async function listChannelCredits(): Promise<归属名单结果> {
  if (包没装("渠道")) return { ok: false, error: "这个版本没有开通渠道" };
  const me = await requireUser();
  if (!(await 能看归属名单(me))) return { ok: false, error: "归属名单只有市场和能看全公司的人能看" };
  return { ok: true, 行: await 读归属显示名单(me) };
}
