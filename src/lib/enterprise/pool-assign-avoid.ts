/**
 * 公海分配的原负责人回避（P-公海-04，T-1063）：操作人不能把自己名下进公海、还在回避期的客户 / 项目分出去（分给谁都一样）。
 * 和 leads/assign-actions.ts 线索公海挡 同一把尺；系统管理员、只读管理员豁免（回避豁免）。接手人是原负责人不在这里管：上级分回原负责人照放行
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 公海客户放回人们 } from "@/lib/owner-log-db";
import { 原负责人回避, 原负责人挡着, 回避豁免 } from "@/lib/project/pool-owner";
import { 回避分配话 } from "./pool-say";
import type { SessionUser } from "@/lib/auth";

/** 这批线索公海项目里要挡的：id → 原因 */
export async function 回避的公海项目(me: SessionUser, ids: string[]): Promise<Map<string, string>> {
  const 挡 = new Map<string, string>();
  if (!原负责人回避() || !ids.length) return 挡;
  for (const id of ids) {
    const p = await 看全部(() => prisma.project.findUnique({ where: { id }, select: { id: true, pooledAt: true } }));
    if (p && (await 原负责人挡着(prisma, me, p))) 挡.set(id, await 回避分配话(id, me.id));
  }
  return 挡;
}

/** 这批公海客户里要挡的 */
export async function 回避的公海客户(me: SessionUser, ids: string[]): Promise<Set<string>> {
  if (!原负责人回避() || !ids.length || (await 回避豁免(me))) return new Set();
  return new Set((await 公海客户放回人们(prisma, [me.id], ids)).keys());
}

/** 挡住的客户那一句：不带客户名（回避的人看不到这位客户） */
export const 回避分客户话 = (几位: number) => `${几位 > 1 ? `${几位} 位客户` : "这位客户"}是从你名下进公海的，按规矩回避：请别的管理分配`;
