"use server";
/** 场景引导（7.1）：跳过一个节点。只记自己的；开关没开、不是企业版、切换视图时一律什么都不做 */
import { requireUser } from "@/lib/auth";
import { llmEnabled } from "@/lib/llm";
import { 记跳过, 读引导事实, 读引导状态 } from "@/lib/enterprise/guide";
import { 角色节点们 } from "@/lib/enterprise/guide-core";
import { 引导身份of } from "@/lib/enterprise/guide-who";
import { 消接收提示 } from "@/lib/enterprise/receive-self";

export async function 跳过引导(节点: string): Promise<{ ok: boolean }> {
  const me = await requireUser();
  if (me.视图由) return { ok: false };
  const 状 = await 读引导状态(me.id, me.guideSeen);
  if (!状.弹) return { ok: false };
  const 身 = await 引导身份of(me.id);
  await 记跳过(me.id, 节点, 角色节点们(身), await 读引导事实(me, 身, await llmEnabled()));
  return { ok: true };
}

/** 新成员首次登录「周末、节假日也接收」提示（E-1240）：弹出就消掉这一格，只消自己的；切换视图时不动 */
export async function 已看接收提示(): Promise<{ ok: boolean }> {
  const me = await requireUser();
  if (me.视图由) return { ok: false };
  await 消接收提示(me.id);
  return { ok: true };
}
