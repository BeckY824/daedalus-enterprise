/**
 * 线索退回公海前的判断（整位客户 T-0853、单条线索 T-0895）：数哪些线索会跟着进公海、把判断记到它们身上、撤销时撤掉。
 *   - 「线索」= 会跟着客户进线索公海的那批项目（pool-link.ts 客户名下在推项目进公海 同一套条件）里停在线索阶段的；商机不问
 *   - 只留痕（EntLeadVerifyLog 一行），节点、培育计划都不动：客户进公海时下一步和培育计划本来就清掉
 */
import type { Prisma } from "@/generated/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 在推项目条件 } from "@/lib/project/active";
import { prisma } from "@/lib/prisma";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { 权限组织 } from "./org";
import { 能放回公海, 能放回客户公海, type 谁 } from "./permissions";
import { 规则开着 } from "./rules";
import { 算放回额度, type 放回额度 } from "./release-cap";
import { 认退回判断, 要退回判断话, 隐藏培育不能选话, 审批后要判断话, 单条要判断话, 单条审批后要判断话, 单条判断选项, 无效走判无效话, 无效项, 退回判断可选, 退回判断存, 退回判断步, 申请带的判断, type 退回判断, type 退回判断来源 } from "./return-judge-core";

export { 申请带的判断, type 退回判断, type 退回判断来源 };
export type 退回判断预告 = { 线索: number; 选项: 退回判断[] };
const 现在可选 = async () => 退回判断可选((await 生效组织规则()).阶段.隐藏潜客培育 === true);

/** 退回框打开时：这几位里会有几条线索一起进公海、能选哪几项。null = 不用问。只数自己退得了的客户，别人的不透露；拦不拦以放的那一刻为准 */
export async function 退回线索判断预告(me: 谁, ids: unknown, 最多: number): Promise<退回判断预告 | null> {
  if (!(await 规则开着("退回前判断"))) return null;
  const 选 = [...new Set((Array.isArray(ids) ? ids : []).filter((x): x is string => typeof x === "string" && !!x))].slice(0, 最多);
  if (!选.length) return null;
  const 组织 = await 权限组织();
  const 们 = (await 分段查(选, (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { id: true, salesOwnerId: true, pool: { select: { customerId: true } } } })))
    .filter((c) => 能放回客户公海(me, { salesOwnerId: c.salesOwnerId, 在公海: !!c.pool }, 组织));
  const 线索 = 们.length ? await 数一起退的线索(prisma, 们) : 0;
  return 线索 ? { 线索, 选项: await 现在可选() } : null;
}

type 核结果 = { ok: true; /** 要记到线索上的判断；null = 不记 */ 判断: 退回判断 | null; /** 随放回台账存，挂审批的批准时照它记；没开开关不带 */ opts?: { 线索判断: 退回判断 | null } } | { ok: false; error: string };
/**
 * 放之前备好判断闸：设置在事务外读（事务占着库的唯一连接），返回的那一句在事务里调，以那一刻名下的线索为准——
 * 框打开之后新建、结束的都算上；一条都没有就不看判断，带了也不记
 */
export async function 备退回判断(带: 退回判断来源): Promise<(tx: Pick<Prisma.TransactionClient, "project">, 们: { id: string; salesOwnerId: string }[]) => Promise<核结果>> {
  if (带.没问过 || !(await 规则开着("退回前判断"))) return async () => ({ ok: true, 判断: null });
  const 判断 = 认退回判断(带.值);
  const 可选 = await 现在可选();
  return async (tx, 们) => {
    const 条 = await 数一起退的线索(tx, 们);
    if (!条) return { ok: true, 判断: null, opts: { 线索判断: null } };
    if (!判断) return { ok: false, error: 带.审批 ? 审批后要判断话 : 要退回判断话(条, 可选) };
    if (!带.审批 && !可选.includes(判断)) return { ok: false, error: 隐藏培育不能选话 };
    return { ok: true, 判断, opts: { 线索判断: 判断 } };
  };
}

/** 单条「项目退回公海」的框打开时能选哪几项（T-0895）。空的 = 不用问：开关关着、不在线索阶段、已结束、在公海、这人退不了（不透露） */
async function 单条退回判断预告(me: 谁, projectId: unknown): Promise<{ 线索判断?: string[] }> {
  if (typeof projectId !== "string" || !projectId || !(await 规则开着("退回前判断"))) return {};
  const p = await prisma.project.findUnique({ where: { id: projectId }, select: { ownerId: true, pooledAt: true, phase: true, result: true } });
  if (!p || p.phase !== "线索" || p.result || p.pooledAt || !能放回公海(me, p, await 权限组织())) return {};
  return { 线索判断: 单条判断选项(await 现在可选()) };
}

/** 单条「项目退回公海」的框要的预告：今天会不会挂待上级审批（E-612）+ 要不要先选线索判断 */
export async function 单条退回预告(me: 谁, projectId: unknown): Promise<放回额度 & { 线索判断?: string[] }> {
  return { ...(await 算放回额度(me, 1)), ...(await 单条退回判断预告(me, projectId)) };
}

/**
 * 单条放回的判断闸（T-0895），同 备退回判断：设置在事务外读，返回的那一句在事务里按那一刻的阶段判。
 * 来源不给 = 没带判断（线索会被拒）；已在别处判过的入口（冷项目三选一、线索验证后退回）和不是退回的（公海捞取）传 没问过
 */
export async function 备单条判断(带: 退回判断来源 = {}): Promise<(phase: string) => 核结果> {
  if (带.没问过 || !(await 规则开着("退回前判断"))) return () => ({ ok: true, 判断: null });
  const 判断 = 认退回判断(带.值);
  const 可选 = await 现在可选();
  return (phase) => {
    if (phase !== "线索") return { ok: true, 判断: null, opts: { 线索判断: null } };
    if (带.值 === 无效项) return { ok: false, error: 无效走判无效话 };
    if (!判断) return { ok: false, error: 带.审批 ? 单条审批后要判断话 : 单条要判断话(单条判断选项(可选)) };
    if (!带.审批 && !可选.includes(判断)) return { ok: false, error: 隐藏培育不能选话 };
    return { ok: true, 判断, opts: { 线索判断: 判断 } };
  };
}

/** 这几位客户退回时会一起进公海的线索有几条（事务里调就以那一刻为准） */
export async function 数一起退的线索(db: Pick<Prisma.TransactionClient, "project">, 们: { id: string; salesOwnerId: string }[]): Promise<number> {
  const 主 = new Map(们.map((c) => [c.id, c.salesOwnerId]));
  const 行 = await 分段查([...主.keys()], (段) => 看全部(() => db.project.findMany({ where: { customerId: { in: 段 }, ...在推项目条件, phase: "线索" }, select: { customerId: true, ownerId: true } })));
  return 行.filter((p) => p.ownerId && p.ownerId === 主.get(p.customerId)).length;
}

/** 判断记到这批刚进公海的项目里停在线索阶段的那些上（同一笔事务、同一个时刻，撤销按时刻认） */
export async function 记退回判断(tx: Pick<Prisma.TransactionClient, "project" | "entLeadVerifyLog">, 项目ids: string[], 判: 退回判断, 操作人: string, 现在: Date): Promise<void> {
  const 线索 = await 分段查(项目ids, (段) => 看全部(() => tx.project.findMany({ where: { id: { in: 段 }, phase: "线索" }, select: { id: true } })));
  if (线索.length) await tx.entLeadVerifyLog.createMany({ data: 线索.map((p) => ({ projectId: p.id, step: 退回判断步, verdict: 退回判断存(判), userId: 操作人, at: 现在 })) });
}

/** 撤销放进公海：那一下记的判断一起撤掉（同一个时刻、同一个人），别的验证记录不动 */
export async function 撤退回判断(tx: Pick<Prisma.TransactionClient, "entLeadVerifyLog">, projectId: string, 操作人: string, 那一刻: Date): Promise<void> {
  await tx.entLeadVerifyLog.deleteMany({ where: { projectId, step: 退回判断步, userId: 操作人, at: 那一刻 } });
}
