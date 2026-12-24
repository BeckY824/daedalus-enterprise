/**
 * 公海分配的原负责人回避（P-公海-04，T-1063）：操作人不能把自己名下进公海、还在回避期的客户 / 项目分出去（分给谁都一样）。
 * 和 leads/assign-actions.ts 线索公海挡 同一把尺；系统管理员、只读管理员豁免（回避豁免）。只管操作人；接手人是原负责人的，90 天内由冷却拦（E-928，return-cooldown）
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 公海客户放回人们 } from "@/lib/owner-log-db";
import { 原负责人回避, 回避豁免 } from "@/lib/project/pool-owner";
import { 冷却起点 } from "./pool-cooldown";
import { 分段查 } from "@/lib/sql-chunk";
import { 回避分配话们 } from "./pool-say";
import type { SessionUser } from "@/lib/auth";

/** 这批线索公海项目里要挡的：id → 原因。和 原负责人挡着 同一判法（poolPrevOwnerId 是我、进公海没满 90 天），整批一次查 */
export async function 回避的公海项目(me: SessionUser, ids: string[]): Promise<Map<string, string>> {
  if (!原负责人回避() || !ids.length || (await 回避豁免(me))) return new Map();
  const 中 = await 看全部(() => 分段查(ids, (段) => prisma.project.findMany({ where: { id: { in: 段 }, poolPrevOwnerId: me.id, pooledAt: { gte: 冷却起点() } }, select: { id: true } })));
  return 中.length ? 回避分配话们(中.map((p) => p.id), me.id) : new Map();
}

/** 这批公海客户里要挡的 */
export async function 回避的公海客户(me: SessionUser, ids: string[]): Promise<Set<string>> {
  if (!原负责人回避() || !ids.length || (await 回避豁免(me))) return new Set();
  return new Set((await 公海客户放回人们(prisma, [me.id], ids)).keys());
}

/** 挡住的客户那一句：不带客户名（回避的人看不到这位客户） */
export const 回避分客户话 = (几位: number) => `${几位 > 1 ? `${几位} 位客户` : "这位客户"}是从你名下进公海的，按规矩回避：请别的管理分配`;
