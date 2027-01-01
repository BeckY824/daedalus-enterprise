/**
 * 首次跟进「没联系上」（T-1372）的读库部分。规则「没联系上顺延」开着时，勾了「没联系上」的沟通（EntNoReach 有行）
 * 在首次跟进超时这条链里不算有效沟通；别的钟和统计照现在算。开关关着一律当没有这些行。
 */
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { 分段查 } from "@/lib/biz-core/chunk-400";
import { 规则开着 } from "@/lib/biz-core/rules";
import { 附件认法 } from "@/lib/biz-core/tri-state-attach-type";
import { 项目不在公海 } from "@/lib/project-core/pool-cond";

/** 勾了却没附凭据，多久以后当没顺延（凭据是沟通保存后才传的，留给上传的时间） */
export const 补凭据分钟 = 5;

export type 顺延行 = { id: string; followUpId: string; projectId: string; ownerId: string; callbackAt: Date; createdAt: Date; remindedAt: Date | null; saidAt: Date | null };

type 库 = typeof prisma | Prisma.TransactionClient;

/** 这几条沟通里哪些附了凭据：录音、通话记录、截图 */
export async function 有凭据的(fids: readonly string[], db: 库 = prisma): Promise<Set<string>> {
  const 附件们 = await 分段查(fids, (段) => db.attachment.findMany({ where: { followUpId: { in: 段 } }, select: { followUpId: true, mime: true, tag: true } }));
  const 录音们 = await 分段查(fids, (段) => db.entCoachRecording.findMany({ where: { followUpId: { in: 段 }, purpose: "沟通", deletedAt: null }, select: { followUpId: true } }));
  return new Set([
    ...附件们.filter((a) => ["录音通话", "图片"].includes(附件认法(a))).map((a) => a.followUpId),
    ...录音们.map((r) => r.followUpId),
  ].filter((id): id is string => !!id));
}

/**
 * 顺延了的行里哪些算用掉一次（T-1815）：那次提醒发过了、有凭据、或还在补凭据的几分钟里。
 * 附件没传上、过了那几分钟的不算，再勾还给；没提醒过、那条沟通已删的也不算（一次都没给到）
 */
export async function 算用掉的<T extends Pick<顺延行, "followUpId" | "createdAt" | "remindedAt">>(行们: readonly T[], 现在: Date, db: 库 = prisma): Promise<T[]> {
  if (!行们.length) return [];
  const fids = 行们.map((r) => r.followUpId), 有凭据 = await 有凭据的(fids, db);
  const 在 = new Set((await 分段查(fids, (段) => db.followUp.findMany({ where: { id: { in: 段 }, deletedAt: null }, select: { id: true } }))).map((f) => f.id));
  return 行们.filter((r) => r.remindedAt || (在.has(r.followUpId) && (有凭据.has(r.followUpId) || 现在.getTime() - r.createdAt.getTime() <= 补凭据分钟 * 60_000)));
}

/**
 * 这几个项目（按现负责人）现在算数的顺延：最新一条顺延了的、没结束、沟通没删、有凭据（或还在补凭据的几分钟里）、
 * 记了以后没换过手（转走又转回的旧顺延作废）。不看开关（调用方判）。
 * 顺延提醒已经发过的，后来删凭据 / 删沟通也照算：仍按那次提醒再过 30 分钟转，不退回原来的钟重新提醒两遍（能多拖近一小时）。
 */
export async function 有效顺延们(们: readonly { id: string; ownerId: string }[], 现在: Date): Promise<Map<string, 顺延行>> {
  const 出 = new Map<string, 顺延行>();
  if (!们.length) return 出;
  const 主 = new Map(们.map((p) => [p.id, p.ownerId]));
  const 行们 = (await 分段查([...主.keys()], (段) => prisma.entNoReach.findMany({ where: { projectId: { in: 段 }, deferred: true, endedAt: null } })))
    .filter((r) => 主.get(r.projectId) === r.ownerId)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  if (!行们.length) return 出;
  const fids = 行们.map((r) => r.followUpId);
  const [在的, 有凭据, 接手们] = await Promise.all([
    分段查(fids, (段) => prisma.followUp.findMany({ where: { id: { in: 段 }, deletedAt: null }, select: { id: true } })),
    有凭据的(fids),
    分段查([...new Set(行们.map((r) => r.projectId))], (段) => prisma.projectNodeLog.findMany({ where: { projectId: { in: 段 }, kind: { in: ["transfer", "pool-claim"] } }, select: { projectId: true, toOwnerId: true, at: true } })),
  ]);
  const 在 = new Set(在的.map((f) => f.id));
  for (const r of 行们) {
    if (出.has(r.projectId) || (!r.remindedAt && !在.has(r.followUpId))) continue;
    if (!r.remindedAt && !有凭据.has(r.followUpId) && 现在.getTime() - r.createdAt.getTime() > 补凭据分钟 * 60_000) continue;
    if (接手们.some((l) => l.projectId === r.projectId && l.toOwnerId === r.ownerId && l.at.getTime() > r.createdAt.getTime())) continue;
    出.set(r.projectId, r);
  }
  return 出;
}

/**
 * 这条链现在按不按顺延走（走一步、盘点超时链、超时时限们、我超时未跟进们 共用）：按的话到收回那一步改成提醒、再给 30 分钟（callbackAt = 原本要收回的那一刻）。
 * 原来那只钟的起点不早于约的时间（改了指定回复时间、驳回 / 删凭据后重新计时、约了回复时间还没到）= 当没顺延，照原来的钟走，
 * 旧的顺延提醒记号也不认（不然新起点不提醒直接转走）。顺延只往后不往前
 */
export const 还算顺延 = (约: 顺延行 | undefined, 原起点: Date): 顺延行 | undefined => (约 && 原起点.getTime() < 约.callbackAt.getTime() ? 约 : undefined);

/** 多给半小时的那次提醒发过了：链当成走到了最后一步（提醒记号 = 那一次） */
export function 顺延记号(约: 顺延行 | undefined, 按分配: boolean, overdueAt: Date | null, overdue2At: Date | null): { overdueAt: Date | null; overdue2At: Date | null } {
  if (!约?.remindedAt) return { overdueAt, overdue2At };
  return 按分配 ? { overdueAt: overdueAt ?? 约.remindedAt, overdue2At: 约.remindedAt } : { overdueAt: 约.remindedAt, overdue2At: null };
}
export const 记顺延提醒 = (id: string, at: Date) => prisma.entNoReach.update({ where: { id }, data: { remindedAt: at } });
/** 待裁定停表：约的时间和提醒记号一起往后挪停掉的那段 */
export const 顺延停表 = (约: 顺延行, 停了: number) => prisma.entNoReach.update({
  where: { id: 约.id },
  data: { callbackAt: new Date(约.callbackAt.getTime() + 停了), ...(约.remindedAt ? { remindedAt: new Date(约.remindedAt.getTime() + 停了) } : {}) },
});
/** 这几个项目上的顺延结束（次数照算） */
export const 结束顺延 = (projectIds: readonly string[], 现在: Date) =>
  分段查(projectIds, async (段) => [await prisma.entNoReach.updateMany({ where: { projectId: { in: 段 }, endedAt: null }, data: { endedAt: 现在 } })]);

/** 进了公海、判了输赢、出了线索阶段、删了的：顺延作废（同一位以后拿回来也不接着算） */
export async function 作废出圈的顺延(现在: Date): Promise<void> {
  const ids = [...new Set((await prisma.entNoReach.findMany({ where: { endedAt: null }, select: { projectId: true } })).map((r) => r.projectId))];
  if (!ids.length) return;
  const 在圈 = new Set((await 分段查(ids, (段) => prisma.project.findMany({ where: { id: { in: 段 }, deletedAt: null, ...项目不在公海, result: null, phase: "线索", customer: { pool: null } }, select: { id: true },
  }))).map((p) => p.id));
  await 结束顺延(ids.filter((id) => !在圈.has(id)), 现在);
}

/** 这几条沟通里哪些在首次跟进链上不算有效沟通 */
export async function 没联系上的沟通(followUpIds: readonly string[]): Promise<Set<string>> {
  if (!followUpIds.length || !(await 规则开着("没联系上顺延"))) return new Set();
  const 行们 = await 分段查(followUpIds, (段) => prisma.entNoReach.findMany({ where: { followUpId: { in: 段 } }, select: { followUpId: true } }));
  return new Set(行们.map((r) => r.followUpId));
}
