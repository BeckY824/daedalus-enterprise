"use server";
/** 在首页提醒条、项目邀请条这些地方点开了某件事：说这件事的消息算读过。只标本人的；看别人时不写库 */
import { requireUser } from "@/lib/auth";
import { 正在切换视图 } from "@/lib/enterprise/view-as";
import { 标这些已读 } from "@/lib/enterprise/notice-settle";
import type { 看过种 } from "@/lib/enterprise/notice-seen";
import { 看过匹配 } from "@/lib/enterprise/notice-seen";

/** 回 true = 真标掉了消息（调用处据此发一次失效事件） */
export async function 看过消息(种: 看过种, 编号?: string): Promise<boolean> {
  const me = await requireUser();
  if (await 正在切换视图()) return false;
  const m = 看过匹配(种, 编号, me.id);
  return !!m && (await 标这些已读({ ...m, 人: me.id })) > 0;
}
