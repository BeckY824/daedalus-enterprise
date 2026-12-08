import { prisma } from "@/lib/prisma";
import { 新功能开着 } from "@/lib/capability";
import { 拆已跳过, 全部节点, type 引导节点id } from "./guide-core";

/** 引导的开关键（能力开关 `enterprise.cap.onboarding-guide`）：默认关，没写 true 就是关；走 能力()，不另加 企业版() 调用 */
export const 引导开关key = "onboarding-guide";

/** 这个账号现在要不要弹引导：开关开着 && 没有「已看过」标记。读不出来一律不弹 */
export async function 读引导状态(userId: string): Promise<{ 弹: boolean; 已跳过: Set<string> }> {
  if (!新功能开着(引导开关key)) return { 弹: false, 已跳过: new Set() };
  try {
    const u = await prisma.user.findUnique({ where: { id: userId }, select: { guideSeen: true, guideDone: true } });
    if (!u || u.guideSeen) return { 弹: false, 已跳过: new Set() };
    return { 弹: true, 已跳过: 拆已跳过(u.guideDone) };
  } catch {
    return { 弹: false, 已跳过: new Set() };
  }
}

/** 跳过一个节点：记下来、不再出；这个人的节点都跳完（或全部节点都记过）就打「已看过」。 */
export async function 记跳过(userId: string, 节点: string, 角色节点: readonly 引导节点id[] = 全部节点): Promise<void> {
  if (!(全部节点 as readonly string[]).includes(节点)) return;
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { guideDone: true } });
  if (!u) return;
  const 已 = 拆已跳过(u.guideDone);
  已.add(节点);
  const 全完 = 角色节点.every((n) => 已.has(n));
  await prisma.user.update({ where: { id: userId }, data: { guideDone: [...已].join(","), ...(全完 ? { guideSeen: true } : {}) } });
}
