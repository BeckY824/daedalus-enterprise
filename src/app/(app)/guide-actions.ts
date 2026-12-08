"use server";
/** 场景引导（7.1）：跳过一个节点。只记自己的；开关没开、不是企业版一律什么都不做 */
import { requireUser } from "@/lib/auth";
import { 记跳过, 读引导状态 } from "@/lib/enterprise/guide";
import { 角色节点们 } from "@/lib/enterprise/guide-core";
import { 引导身份of } from "@/lib/enterprise/guide-who";

export async function 跳过引导(节点: string): Promise<{ ok: boolean }> {
  const me = await requireUser();
  const 状 = await 读引导状态(me.id);
  if (!状.弹) return { ok: false };
  await 记跳过(me.id, 节点, 角色节点们(await 引导身份of(me.id)));
  return { ok: true };
}
