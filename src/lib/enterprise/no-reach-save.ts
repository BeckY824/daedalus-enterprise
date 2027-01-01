/**
 * 记沟通时勾了「没联系上」（T-1372）的校验和落库：客户页 saveFollowUp、项目页 记项目沟通Action 都走这里。
 * 勾了并附凭据 = 首次跟进多给半小时，只有一次（T-1815）：收回时刻由服务端算，界面不填时间。
 * 进事务前 备没联系上（判能不能多给），和沟通同一个事务里 落（EntNoReach 一行），再把 回() 带给界面。
 * 只给新记的沟通用；改已有的不收。
 */
import { 分段写 } from "@/lib/sql-chunk";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 规则开着 } from "@/lib/biz-core/rules";
import { beijingWallIso } from "@/lib/business-clock";
import { 顺延判断, 认顺延次数原文, 顺延次数key, 只记话, type 没联系上须知 } from "./no-reach-core";
import { 有凭据的, 算用掉的, 补凭据分钟 } from "./no-reach";
import { 接手时刻, 超时时限们, 负责人跟过的 } from "./reply-overdue";
import { 请选接通话, type 沟通附件 } from "@/lib/biz-core/tri-state-attach-type";

/** 两个保存动作收的字段。再联系时间：旧页面还会带，收下不用；已接通 = 附了通话记录时人选了「接通了」 */
export type 没联系上入参 = { 没联系上?: boolean; 再联系时间?: string | null; 已接通?: boolean };

export const 不是负责人话 = "你不是这条线索现在的负责人，这次照普通沟通记，不多给时间";
export const 过了线索话 = "这个项目不在线索阶段了，这次照普通沟通记，不多给时间";
export const 没在计时话 = "首次跟进现在没有在计时，这次照普通沟通记，不多给时间";
export const 没凭据话 = "没附截图、录音或通话记录，这次不多给时间，照原来的时间算";

/** 首次跟进还在计时、本人是现负责人、还在线索阶段 = 回收回时刻（原 = 本来几时收回，加 = 多给半小时后，null = 现在停着、没有钟点；续 = 那次提醒已经发过的，按它算几时收回）；不然回为什么不多给。项目读不到 = ""（让保存那边去说） */
async function 收回时刻或因为(userId: string, projectId: string, 现在: Date): Promise<{ 原: Date; 加: Date | null; 续: Date | null; 不收回?: true } | string> {
  return 看全部(async () => {
    const p = await prisma.project.findUnique({
      where: { id: projectId },
      select: { id: true, ownerId: true, customerId: true, phase: true, result: true, pooledAt: true, awaitAssignAt: true, deletedAt: true, customer: { select: { pool: { select: { customerId: true } } } } },
    });
    if (!p) return "";
    if (p.ownerId !== userId) return 不是负责人话;
    if (p.phase !== "线索" || p.result || p.pooledAt || p.awaitAssignAt || p.deletedAt || p.customer.pool) return 过了线索话;
    // 链还没起（第一次提醒以前）也要从接手那刻算，不是从勾的这一刻；查不到接手记录 = 按计时基准
    const 收 = new Map<string, { 原: Date; 加: Date | null; 续: Date | null; 不收回?: true }>(), 接手于 = (await 接手时刻(p.id, p.ownerId)) ?? new Date(0);
    if (!(await 超时时限们([{ id: p.id, 接手于 }], 现在, 收)).has(p.id) || (await 负责人跟过的([p])).has(p.id)) return 没在计时话;
    return 收.get(p.id) ?? 没在计时话;
  });
}

/** 记沟通界面要不要摆「没联系上」：开关开着、本人是现负责人、首次跟进正在计时才给 */
export async function 读没联系上(userId: string, projectId: string, 现在 = new Date()): Promise<没联系上须知 | null> {
  if (!(await 规则开着("没联系上顺延"))) return null;
  const 收 = await 收回时刻或因为(userId, projectId, 现在);
  if (typeof 收 === "string") return null;
  const 行们 = await prisma.entNoReach.findMany({ where: { projectId, ownerId: userId, deferred: true }, select: { followUpId: true, createdAt: true, remindedAt: true } });
  const 已用 = (await 算用掉的(行们, 现在)).length;
  const 上限 = 认顺延次数原文((await prisma.setting.findUnique({ where: { key: 顺延次数key } }))?.value);
  return { 上限, 已用, 到: 收.加?.toISOString() ?? null, ...(收.不收回 ? { 只记: true as const } : {}) };
}

export async function 备没联系上(x: 没联系上入参 & { userId: string; projectId: string; 附件?: 沟通附件; 录音id?: string | null; 现在?: Date }) {
  const 要问 = x.没联系上 !== true && x.已接通 !== true && !!x.附件?.通话记录 && !x.录音id;
  if ((x.没联系上 !== true && !要问) || !(await 规则开着("没联系上顺延"))) return null;
  const 现在 = x.现在 ?? new Date();
  if (要问) return typeof (await 收回时刻或因为(x.userId, x.projectId, 现在)) !== "string" ? { ok: false as const, error: 请选接通话 } : null;
  const 收 = await 收回时刻或因为(x.userId, x.projectId, 现在);
  if (收 === "") return null;
  const 不因 = typeof 收 === "string" ? 收 : null;
  const 有凭据 = !!(x.附件?.录音通话 || x.附件?.图片);
  let 话: string | undefined = 不因 ?? undefined, 到: Date | null = null, 给了 = false;
  return {
    ok: true as const,
    /** 这次真的按没联系上记 */
    算: !不因,
    /** 接在记沟通那条操作日志后面（落 完再读）；这次没当「没联系上」记的 = 空 */
    get 尾() { return 不因 ? "" : 到 ? `（没联系上，多给半小时，到 ${beijingWallIso(到).slice(5, 16).replace("T", " ")}）` : 给了 ? "（没联系上，多给半小时）" : "（没联系上）"; },
    /** 和沟通同一个事务里调 */
    async 落(tx: Prisma.TransactionClient, followUpId: string): Promise<void> {
      if (typeof 收 === "string") return;
      const p = await tx.project.findUnique({ where: { id: x.projectId }, select: { ownerId: true } });
      if (p && p.ownerId !== x.userId) { 话 = 不是负责人话; return; }
      let 顺延 = false, 约 = 收.原, 提醒于: Date | null = null;
      话 = 收.不收回 ? 只记话 : 没凭据话;
      if (有凭据 && !收.不收回) {
        const 行们 = await tx.entNoReach.findMany({ where: { projectId: x.projectId, ownerId: x.userId, deferred: true }, select: { id: true, followUpId: true, callbackAt: true, createdAt: true, endedAt: true, remindedAt: true }, orderBy: { createdAt: "desc" } });
        // 连点两下、两个标签同时存（几分钟内）：算一次。先存的凭据已经传上（或提醒发过）就留着它，这条只记一笔：这条的附件可能传不上；
        // 先存的还没传上，次数和计时挪到后存的这条上
        const 同一次 = 行们.filter((r) => !r.endedAt && 现在.getTime() - r.createdAt.getTime() <= 补凭据分钟 * 60_000);
        const 上限 = 认顺延次数原文((await tx.setting.findUnique({ where: { key: 顺延次数key } }))?.value);
        const 判 = 顺延判断((await 算用掉的(行们.filter((r) => !同一次.includes(r)), 现在, tx)).length, 上限);
        顺延 = 判.顺延;
        给了 = 判.顺延;
        话 = 判.顺延 ? undefined : 判.话;
        if (顺延) { 到 = 同一次[0]?.remindedAt ? 收.续 : 收.加; if (同一次[0]) { 约 = 同一次[0].callbackAt; 提醒于 = 同一次[0].remindedAt; } }
        const 传上了 = 同一次.length ? await 有凭据的(同一次.map((r) => r.followUpId), tx) : new Set<string>();
        const 算数 = new Set((await 算用掉的(同一次, 现在, tx)).map((r) => r.id)); // 沟通已删的不算数，计时仍挪到这条
        if (同一次.some((r) => 算数.has(r.id) && (r.remindedAt || 传上了.has(r.followUpId)))) 顺延 = false;
        if (顺延 && 同一次.length) await 分段写(同一次.map((r) => r.id), (段) => tx.entNoReach.updateMany({ where: { id: { in: 段 } }, data: { deferred: false } }));
      }
      await tx.entNoReach.create({ data: { followUpId, projectId: x.projectId, ownerId: x.userId, callbackAt: 约, saidAt: 约, remindedAt: 提醒于, deferred: 顺延, createdAt: 现在 } });
    },
    /** 带给界面：没顺延 = 为什么没多给；多给到 = 最晚几时记（ISO），null = 多给了、现在停着没有钟点 */
    回: (): { 没顺延?: string; 多给到?: string | null } => (话 ? { 没顺延: 话 } : 给了 ? { 多给到: 到?.toISOString() ?? null } : {}),
  };
}
