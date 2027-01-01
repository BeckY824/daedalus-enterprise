/**
 * T-0844（Even E-1607 3A）：批量自动分配时同一位客户勾了几条，超时自动转时后转的几条跟着第一条，给同一位。
 * 「一起分的」靠转让留痕里的 同客户一起分记号 认：这条最近一次换人（超时自动转、按豁免转出的不算换人起点）带记号；
 * 之后又被人手转过、那次不带记号的，就不算一起分的了。只比「分给同一个人且带记号」，不分批次：同一位客户两批先后分给同一人也算一起。
 * 第一条 = 一起分的几条里，在这条到现负责人手上之后、从现负责人手上超时转走的最早那条；跟它现在的负责人。
 * 那位能不能接由 自动分给 按原有规则判（参与状态、线、排除、冷却、回收暂停、人手转给他时的名额），接不了照原规则另挑。
 */
import type { Prisma } from "@/generated/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 是超时自动转痕, 超时自动转理由 } from "@/lib/project-core/timeout";
import { 项目不在公海 } from "@/lib/project-core/pool-cond";
import { 同客户一起分记号 } from "@/lib/project-core/transfer-log-text";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 记回收 } from "@/lib/enterprise/recycle-cap";

export { 同客户一起分记号 };

type 库 = Pick<Prisma.TransactionClient, "project" | "projectNodeLog">;

/** 本条和同客户 兄弟们 的换人留痕（按时间排）。本条不是一起分的 = null；兄弟痕 = 一起分的那几条的全部换人留痕 */
async function 一起分的痕(db: 库, projectId: string, 兄弟们: string[], 原: string) {
  const 痕们 = await 分段查([projectId, ...兄弟们], (段) => db.projectNodeLog.findMany({ where: { projectId: { in: 段 }, kind: { in: ["transfer", "pool-claim"] } },
    select: { id: true, projectId: true, kind: true, userId: true, reason: true, fromOwnerId: true, toOwnerId: true, at: true },
  }));
  痕们.sort((a, b) => +a.at - +b.at || (a.id < b.id ? -1 : 1));
  const 带记号 = (l: (typeof 痕们)[number]) => !!l.reason?.includes(同客户一起分记号);
  const 本条痕 = 痕们.filter((l) => l.projectId === projectId);
  const 起点 = 本条痕.filter((l) => !是超时自动转痕(l)).at(-1);
  const 到手 = 本条痕.filter((l) => l.toOwnerId === 原).at(-1);
  if (!起点 || !到手 || !带记号(起点)) return null;
  const 一起的 = new Set(痕们.filter((l) => l.projectId !== projectId && l.toOwnerId === 起点.toOwnerId && 带记号(l)).map((l) => l.projectId));
  return { 本条痕, 到手, 兄弟痕: 痕们.filter((l) => 一起的.has(l.projectId)) };
}

/**
 * 本条刚从 原 手上超时转走：一起分的另一条是不是已经先从他手上超时转走过（这条那时就在他手上），是 = 那次回收记过了。
 * 按留痕先后认，两个后台任务同时转也只有最早那条记。按豁免转出的不记回收，不算数
 */
async function 同批已记过回收(db: 库, projectId: string, 原: string): Promise<boolean> {
  const 本条 = await db.project.findUnique({ where: { id: projectId }, select: { customerId: true } });
  if (!本条) return false;
  const 兄弟 = await db.project.findMany({ where: { customerId: 本条.customerId, id: { not: projectId } }, select: { id: true } });
  if (!兄弟.length) return false;
  const 一起 = await 一起分的痕(db, projectId, 兄弟.map((p) => p.id), 原);
  if (!一起) return false;
  const 超时走的 = (l: (typeof 一起.本条痕)[number]) => l.fromOwnerId === 原 && 是超时自动转痕(l) && !!l.reason?.includes(超时自动转理由);
  const 本次 = 一起.本条痕.filter(超时走的).at(-1);
  return !!本次 && 一起.兄弟痕.some((l) => 超时走的(l) && +l.at >= +一起.到手.at && (+l.at < +本次.at || (+l.at === +本次.at && l.id < 本次.id)));
}

/** 超时转走记原负责人一次回收，同批合计一次。扫描里传 延后记，由 攒回收记次 等这几条都转完再记 */
export async function 记超时回收(原: string, projectId: string, 现在?: Date, 延后记?: (记: () => Promise<void>) => void): Promise<void> {
  const 记 = async () => {
    if (!(await 看全部(() => 同批已记过回收(prisma, projectId, 原)))) await 记回收(原, "超时", `overdue:${projectId}:${(现在 ?? new Date()).getTime()}`, 现在);
  };
  if (延后记) 延后记(记); else await 记();
}

/** 超时扫描用：回收记次按（原负责人、客户）攒着，这一组最后一条走完才记；走完() 不传 = 出错收尾，全记掉 */
export function 攒回收记次(排好: readonly { ownerId: string; customerId: string }[]) {
  const 组of = (p: { ownerId: string; customerId: string }) => `${p.ownerId}:${p.customerId}`;
  const 末位 = new Map(排好.map((p, i) => [组of(p), i]));
  const 欠 = new Map<string, (() => Promise<void>)[]>();
  return {
    收: (p: { ownerId: string; customerId: string }) => (记: () => Promise<void>) => void 欠.set(组of(p), [...(欠.get(组of(p)) ?? []), 记]),
    async 走完(i?: number): Promise<void> {
      for (const 组 of [...欠.keys()].filter((k) => i === undefined || 末位.get(k) === i)) {
        const 们 = 欠.get(组)!;
        欠.delete(组);
        for (const 记 of 们) await 记().catch((e) => console.error("[超时自动转] 回收次数没记上", e));
      }
    },
  };
}

/** 这个人在这位客户上有没有过占名额的分配记录 */
export async function 在客户上占过名额(db: Pick<Prisma.TransactionClient, "project" | "entLeadAssign">, userId: string, customerId: string): Promise<boolean> {
  const ids = (await db.project.findMany({ where: { customerId }, select: { id: true } })).map((p) => p.id);
  const 数 = await 分段查(ids, async (段) => [await db.entLeadAssign.count({ where: { toUserId: userId, counted: true, projectId: { in: 段 } } })]);
  return 数.some((n) => n > 0);
}

export async function 超时跟随人(db: Pick<Prisma.TransactionClient, "project" | "projectNodeLog">, projectId: string, 原: string): Promise<string | null> {
  const 本条 = await db.project.findUnique({ where: { id: projectId }, select: { customerId: true } });
  if (!本条) return null;
  const 兄弟 = (await db.project.findMany({
    where: { customerId: 本条.customerId, id: { not: projectId }, ...项目不在公海, awaitAssignAt: null },
    select: { id: true, ownerId: true },
  })).filter((p) => !!p.ownerId && p.ownerId !== 原);
  if (!兄弟.length) return null;
  const 一起 = await 一起分的痕(db, projectId, 兄弟.map((p) => p.id), 原);
  const 第一条 = 一起?.兄弟痕.find((l) => l.fromOwnerId === 原 && +l.at >= +一起.到手.at && 是超时自动转痕(l));
  return 兄弟.find((p) => p.id === 第一条?.projectId)?.ownerId ?? null;
}

/** 这次勾选里，同一位客户不止一条的那些项目 */
export async function 同客户多条的(db: Pick<Prisma.TransactionClient, "project">, ids: readonly string[]): Promise<Set<string>> {
  const 们 = await 分段查([...ids], (段) => db.project.findMany({ where: { id: { in: 段 } }, select: { id: true, customerId: true } }));
  const 数 = new Map<string, number>();
  for (const p of 们) 数.set(p.customerId, (数.get(p.customerId) ?? 0) + 1);
  return new Set(们.filter((p) => 数.get(p.customerId)! > 1).map((p) => p.id));
}
