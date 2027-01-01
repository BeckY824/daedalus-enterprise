/**
 * AI 计划卡确认时核「这个时间是不是已经排过一条」（T-1578）：同一句话发两遍会出两张卡，两张都确认不能排成两条。
 * 同一件 = 本人、同一客户、同一项目、同一时刻、同一方式，还没完成；标题不看（AI 每次措辞会变）。
 * 没说几点或没说方式的（系统代填的钟点、「其他方式」）凭时刻和方式认不准，标题也一样才算同一件。
 * 已经在的可能是客户跟进计划，也可能写成了项目下一步，两边都核。核和写在同一个事务里，两张几乎同时点也只进一条。
 * 走进程内异步上下文：只有计划卡确认这一段会核，页面上手工排计划、改期卡不受影响。
 */
import type { Prisma } from "@/generated/prisma";
import { 全进程上下文 } from "@/lib/process-als";
import { 写前核, 卡写记号 } from "@/lib/biz-core/ai-card-once";
import { 看全部 } from "@/lib/team-scope";
import { 解析下一步时间 } from "@/lib/project-core/next-step-time";
import { 时刻转北京墙钟 } from "@/lib/project-core/time-fields";
import { 下一步给看 } from "@/lib/project/next-step-view";

type 我 = { id: string; name: string; role: string };
type 要排的 = {
  客户: string; 方式: string; 刻: Date;
  /** 卡上带的项目 */ 挂?: string;
  /** 这张会写到哪个项目的下一步（落点定了才有） */ 落点?: string;
  /** 改期卡、同一批里的另一件：不拦，只记方式 */ 不拦: boolean;
  /** 给了 = 标题也得一样才算同一件（要核标题） */ 标题?: string;
};
/** 卡上的钟点（人没改过）或方式是代填的：两件不同的事也会撞在一起，得连标题一起比 */
export const 要核标题 = (p: { subject: string; plannedAt: string; method?: string; 默认钟点?: string }): string | undefined =>
  !p.plannedAt.includes("T") || (p.默认钟点 && 时刻转北京墙钟(p.plannedAt)?.slice(11) === p.默认钟点) || p.method === "其他方式" ? p.subject.trim() : undefined;
const 上下文 = 全进程上下文<要排的 & { 我id: string }>("计划卡同刻核");
export const AI计划卡来源 = "AI 跟进计划卡";

class 同刻已排 extends Error {
  constructor(readonly 标题: string, readonly 项目: string) { super("这个时间已经排过一条"); }
}

/** 包住计划卡的整段写入；里面核到已经排过的就回一句话，什么都不写 */
export async function 拦同刻<T>(me: 我, 要: Omit<要排的, "刻"> & { 刻: Date | null }, 做: () => Promise<T>): Promise<T | { ok: false; error: string }> {
  const { 刻 } = 要;
  if (!刻 || !要.方式) return 做();
  try {
    return await 上下文.run({ ...要, 刻, 我id: me.id }, () => 写前核.run(核同刻, async () => await 做()));
  } catch (e) {
    if (!(e instanceof 同刻已排)) throw e;
    return { ok: false, error: `这个时间已经排过一条：${await 下一步给看(me, 要.客户, e.项目, e.标题)}。要再排一条，请改个时间，或到客户页里排` };
  }
}
/** 落点定下来后补上 */
export const 记同刻落点 = (项目: string): void => { const 要 = 上下文.getStore(); if (要) 要.落点 = 项目; };
/** 被顶下来另记的原来那件：不是新排的，不核 */
export const 不核同刻 = <T>(做: () => T): T => 上下文.exit(() => 写前核.exit(做));
/** 写项目下一步时跟着记下的方式：下一步自己没有方式这一格 */
export const 这张方式 = (): string | undefined => 上下文.getStore()?.方式;

/** 项目现在这条下一步是我用计划卡写的话，当时的方式；认不出（人手填的、别人写的）回 undefined。首页卡认卡片记号（和写入同一事务），飞书卡没有记号、认操作日志，取晚的 */
export async function 下一步方式(tx: Prisma.TransactionClient, 我id: string, 项目: string, 刻: Date): Promise<string | undefined> {
  const iso = 刻.toISOString();
  const 记 = await tx.entAiCardOnce.findFirst({ where: { userId: 我id, AND: [{ result: { contains: `"记录":${JSON.stringify(项目)}` } }, { result: { contains: `"刻":"${iso}"` } }] }, orderBy: { at: "desc" }, select: { result: true, at: true } });
  const 志 = await tx.auditLog.findFirst({ where: { entity: "Project", entityId: 项目, userId: 我id, action: "update", detail: { contains: `"来源":"${AI计划卡来源}"` } }, orderBy: { at: "desc" }, select: { detail: true, at: true } });
  const 志里 = 志?.detail ? (JSON.parse(志.detail) as { 方式?: string; 下一步时间?: { 新?: string } }) : null;
  const 志方式 = 志里?.下一步时间?.新 === iso ? 志里.方式 : undefined;
  if (!记 || (志方式 && 志!.at > 记.at)) return 志方式;
  return (JSON.parse(记.result) as { 方式?: string }).方式;
}

/** 写之前在同一个事务里调；已经排过就抛出，整笔不写 */
export async function 核同刻(tx: Prisma.TransactionClient): Promise<void> {
  const 要 = 上下文.getStore();
  if (!要 || 要.不拦) return;
  // 同一张卡点了两次：留给卡片记号认，照旧回第一次的结果
  const 卡 = 卡写记号.getStore();
  if (卡 && (await tx.entAiCardOnce.findUnique({ where: { userId_key: { userId: 卡.用户id, key: 卡.key } }, select: { id: true } }))) return;
  const 们 = await 看全部(() => tx.followPlan.findMany({
    where: { customerId: 要.客户, ownerId: 要.我id, done: false, method: 要.方式 },
    select: { subject: true, plannedAt: true, plannedOn: true, plannedHasTime: true, tagProjectId: true, afterSaleProjectId: true, projectId: true },
    orderBy: { createdAt: "asc" },
  }));
  for (const p of 们) {
    // 只有日期的按 08:30 比，同写进项目下一步时补的钟点
    const 刻 = p.plannedOn && p.plannedHasTime === false ? 解析下一步时间(p.plannedOn) : p.plannedAt;
    // 售后回访存的主题前面带着「售后回访 · 项目名 · 」（after-sale-plan.ts），比后面那截
    const 同题 = 要.标题 === undefined || p.subject.trim() === 要.标题 || (!!p.afterSaleProjectId && p.subject.endsWith(` · ${要.标题}`));
    if (刻?.getTime() !== 要.刻.getTime() || !同题) continue;
    const 项 = p.tagProjectId ?? p.afterSaleProjectId ?? p.projectId;
    if (要.挂 ? 项 === 要.挂 : !项 || !要.落点 || 项 === 要.落点) throw new 同刻已排(p.subject, 项 ?? 要.落点 ?? "");
  }
  const { 落点 } = 要;
  if (!落点) return;
  const q = await 看全部(() => tx.project.findUnique({ where: { id: 落点 }, select: { nextStepAt: true, nextStepText: true } }));
  if (q?.nextStepAt?.getTime() !== 要.刻.getTime() || (要.标题 !== undefined && q.nextStepText?.trim() !== 要.标题)) return;
  if ((await 下一步方式(tx, 要.我id, 落点, 要.刻)) === 要.方式) throw new 同刻已排(q.nextStepText?.trim() || "项目下一步", 落点);
}
