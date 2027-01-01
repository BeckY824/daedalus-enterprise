/** 改沟通时把下一步同步到项目（projects/actions.ts 用；都在调用方的事务里跑，权限和资格由调用方先核过；不带 "use server"） */
import type { Prisma } from "@/generated/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 下一步有效时刻 } from "@/lib/project-core/next-step-time";

export type 下一步痕 = { 项目: string; 改了: string[]; 原下一步: string | null; 原下一步时间: string | null };

/**
 * 下一步跟着改（改项目沟通 在存沟通的事务里核过资格后调）：这条的下一步时间（时限提醒按它算）、项目上的下一步做什么 / 下一步时间一起换，和记的时候写法一样；
 * 没变不写、不留痕。下一步时间只提醒、不改回收日（11-18），这里不碰回收
 */
export async function 改沟通的下一步(tx: Prisma.TransactionClient, projectId: string, followUpId: string, 新: { 文字: string | null; 时间: Date | null }): Promise<下一步痕 | null> {
  // F-062：按有效时刻比（老北京 00:00 = 08:30），老记录只改正文不误记「改了下一步时间」
  const 时 = (d: Date | null | undefined) => 下一步有效时刻(d)?.getTime() ?? null;
  const p = await 看全部(() => tx.project.findUnique({ where: { id: projectId }, select: { name: true, nextStepText: true, nextStepAt: true } }));
  const 元 = await 看全部(() => tx.entFollowUpMeta.findUnique({ where: { followUpId }, select: { nextAt: true } }));
  if (!p) return null;
  const 改了: string[] = [];
  if ((p.nextStepText ?? null) !== 新.文字) 改了.push("下一步");
  if (时(p.nextStepAt) !== 时(新.时间) || (元 && 时(元.nextAt) !== 时(新.时间))) 改了.push("下一步时间");
  if (!改了.length) return null;
  if (元) await tx.entFollowUpMeta.update({ where: { followUpId }, data: { nextAt: 新.时间 } });
  await tx.project.update({ where: { id: projectId }, data: { nextStepText: 新.文字, nextStepAt: 新.时间 } });
  return { 项目: p.name, 改了, 原下一步: p.nextStepText, 原下一步时间: p.nextStepAt?.toISOString() ?? null };
}

/** 设出项目上当前下一步时间的那条沟通：下一步时间对得上、没删、最近写下的一条。对不上就只改项目 */
export async function 设出下一步的沟通(tx: Prisma.TransactionClient, projectId: string, 现: Date | null): Promise<string | null> {
  if (!现) return null;
  const 行 = await 看全部(() => tx.entFollowUpMeta.findFirst({
    where: { projectId, nextAt: 现, followUp: { deletedAt: null } },
    orderBy: { followUp: { createdAt: "desc" } },
    select: { followUpId: true },
  }));
  return 行?.followUpId ?? null;
}
