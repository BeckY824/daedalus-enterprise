/**
 * 冷项目三选一「放回公海」那一笔事务里的复核（1213A-cold180）。单独一个文件：lib/project/db.ts 引它，而 cold-choice.ts 引 db.ts，放一起会成环。
 */
import type { Prisma } from "@/generated/prisma";

/** 三选一「放回公海」那一笔事务里要对的快照：读卡的时刻 + 当时旁表那一行 */
export type 三选一放回快照 = { 读于: Date; 轮: import("./cold-choice").冷轮 | null };
/**
 * 放回的事务里再核一遍（总控 12-13 八）：负责人仍是我、项目仍在线索 / 商机没结局不在公海、没被别的标签页选过继续跟（旁表那一行没变）、
 * 读卡之后没有新的动静（换节点 / 新挂的沟通）= 仍到档。事务里不能走全局 prisma（SQLite 一个连接），天数不重算，用「读卡后没有新动静 + 旁表没变」代替。
 * 回 null = 通过，否则回要给用户看的话。
 */
export async function 三选一放回复核(tx: Pick<Prisma.TransactionClient, "project" | "entProjectCold" | "projectNodeLog" | "followUpProject">, 我: string, projectId: string, 快照: 三选一放回快照): Promise<string | null> {
  const p = await tx.project.findUnique({ where: { id: projectId }, select: { ownerId: true, phase: true, result: true, pooledAt: true } });
  if (!p || p.pooledAt || p.result || !["线索", "商机"].includes(p.phase)) return "这个项目现在不用三选一，刷新看看";
  if (p.ownerId !== 我) return "这个项目已经换了负责人，刷新看看";
  const 轮 = await tx.entProjectCold.findUnique({ where: { projectId }, select: { coldDay: true, deferCount: true, deferNext: true } });
  const 同 = (!轮 && !快照.轮) || (!!轮 && !!快照.轮 && 轮.coldDay === 快照.轮.coldDay && 轮.deferCount === 快照.轮.deferCount && 轮.deferNext === 快照.轮.deferNext);
  if (!同) return "刚刚已经有人处理过了，刷新看看";
  const 新动静 = (await tx.projectNodeLog.count({ where: { projectId, kind: "node", at: { gt: 快照.读于 } } })) + (await tx.followUpProject.count({ where: { projectId, followUp: { createdAt: { gt: 快照.读于 } } } }));
  if (新动静 > 0) return "这个项目刚刚有了新动静，已经不用三选一，刷新看看";
  return null;
}
