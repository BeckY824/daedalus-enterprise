/**
 * 删沟通带走下一步（T-0788）：项目现在的下一步确实是这条沟通带出来的、之后没人改过，删这条时一并清空。
 * 删沟通、AI 卡撤销沟通都走 deleteFollowUp，判断只写在这里。不回填更早的下一步（写的时候顶下了同事刚改的那件除外，T-1472：退回那件）；回收站恢复这条沟通时不带回。
 *
 * 怎么认：写下一步的那几处在操作日志 detail 里记「带出下一步」（项目、时间、指纹；没加列）。删时取这条最近一份，
 * 和项目上现在的文字、时间算出来的指纹比，要一字不差。认不出的一律不动：没有这份记录的老沟通、只写了时间而文字是更早留下的、
 * 之后有人动过项目下一步（哪怕又改回一样的）、同项目还有没删的沟通（不论先后，含首条）写了同一份。
 * 日志不留下一步原文：客户转走、进公海后，看得到日志的人不一定还能看这个客户。
 */
import { createHash, createHmac } from "node:crypto";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { readSecretStrict } from "@/lib/secret";
import { 分段查, 分片 } from "@/lib/sql-chunk";
import { 看全部 } from "@/lib/team-scope";
import { 计划内容列, 计划版of } from "@/lib/project-core/clash-plan";
import { 时刻转北京墙钟 } from "@/lib/project-core/time-fields";
import { 能改项目下一步时间 } from "@/lib/biz-core/project-can";
import { 查完再写 } from "@/lib/check-then-write";
import type { 权限组织 } from "@/lib/biz-core/org";

type 下一步 = { nextStepText?: string | null; nextStepAt?: Date | null };

/** 写和比都用这一个。带服务端密钥、项目编号和时间：常见短句拿去逐个试也对不出原文 */
const 指纹of = (projectId: string, 文字: string | null, 时间: string | null) =>
  createHmac("sha256", readSecretStrict()).update(`follow-next-step:${JSON.stringify([projectId, 时间, 文字])}`).digest("hex");

/** 哪把密钥算的：换过 AUTH_SECRET 以后，旧指纹对不上不等于写的是别的事 */
const 钥号of = () => createHmac("sha256", readSecretStrict()).update("follow-next-step:key").digest("hex").slice(0, 8);

/** 「当时看到的下一步」（T-1472）：出卡、开表单时带上，写的时候比。只有指纹，不带原文 */
export const 下一步指纹 = (projectId: string, x: 下一步) => 指纹of(projectId, x.nextStepText || null, x.nextStepAt?.toISOString() ?? null);
export const 下一步版of = (projectId: string, x: 下一步) => `${钥号of()}.${下一步指纹(projectId, x)}`;
/** 库里现在的和当时看到的不是同一份。版是换密钥前算的、认不出的：回 false，按没带算 */
export const 下一步变了 = (projectId: string, 版: string, 现: 下一步) => /^[0-9a-f]{8}\.[0-9a-f]{64}$/.test(版) && 版.startsWith(`${钥号of()}.`) && 版 !== 下一步版of(projectId, 现);

/**
 * 拼进日志 detail 的那一格；没写下一步 = 空。followUpId 不给 = 建项目带出的首条沟通（按 withProjectCreate 认）。
 * 只给程序认，操作记录页展开明细时整格不显示（audit-detail.ts）
 */
export function 带出下一步(projectId: string | null | undefined, x: 下一步 | null | undefined, followUpId?: string, 留: { 留?: 记下的["留"] } = {}) {
  if (!projectId || !x || (!x.nextStepText && !x.nextStepAt)) return {};
  const 时间 = x.nextStepAt?.toISOString() ?? null;
  return { 带出下一步: { 项目id: projectId, ...(followUpId ? { 沟通id: followUpId } : {}), 时间, 指纹: 指纹of(projectId, x.nextStepText || null, 时间), 钥号: 钥号of(), ...留 } };
}

type 记下的 = { 项目id: string; 沟通id?: string; 时间: string | null; 指纹: string; 钥号?: string;
  /** 写的时候顶下了同事刚改的那件（T-1472，next-step-clash.ts 留记of）：删这条时退回那件 */
  留?: { 时间: string | null; 计划?: string; 计划版?: string; 同事?: true } };
const 有记 = { detail: { contains: '"带出下一步":' } };
function 读记(detail: string | null): 记下的 | null {
  try { return (JSON.parse(detail ?? "null") as { 带出下一步?: 记下的 } | null)?.带出下一步 ?? null; } catch { return null; }
}

/**
 * 这条沟通记的时候和同事写的是同一件事（「留」里只有日子、没另记计划），项目上现在也还是这件：回同事定的日子。
 * 改沟通把下一步换成别的事之前问（T-1472）：换掉以后项目上就找不到同事那句了。不是这样回 null
 */
export async function 同事那件还在(tx: Prisma.TransactionClient, projectId: string, followUpId: string, 事项: string | null): Promise<{ 时间: string | null } | null> {
  const 行们 = await tx.auditLog.findMany({ where: { ...有记, entity: "FollowUp", entityId: followUpId }, orderBy: { at: "desc" }, select: { detail: true } });
  const 记 = 行们.map((r) => 读记(r.detail)).find((x) => x?.留 && x.项目id === projectId && x.沟通id === followUpId);
  if (!记?.留?.同事 || 记.留.计划 || !事项 || 指纹of(projectId, 事项, 记.时间) !== 记.指纹) return null;
  return { 时间: 记.留.时间 };
}

/**
 * 这一刻之后有没有人直接动过项目的下一步（待办上改时间、AI 计划卡）。写入和撤销已经抵掉的那一对不算（撤销日志的「撤的日志id」指着写入那条），
 * 删沟通时系统退回的也不算；别人改过的，哪怕又改回一样的，照算。不算 = 正在撤的那笔写入自己的日志
 */
async function 有人动过(tx: Prisma.TransactionClient, projectId: string, 起: Date, 不算?: string): Promise<boolean> {
  const 行们 = await tx.auditLog.findMany({ where: { entity: "Project", entityId: projectId, action: "update", at: { gte: 起 }, detail: { contains: '"下一步时间":' } }, select: { id: true, detail: true } });
  const 抵 = new Set(不算 ? [不算] : []);
  for (const r of 行们) {
    try {
      const d = JSON.parse(r.detail ?? "null") as { 撤的日志id?: unknown; 原因?: unknown } | null;
      if (typeof d?.撤的日志id === "string") 抵.add(r.id).add(d.撤的日志id);
      else if (d?.原因 === "删沟通带走") 抵.add(r.id);
    } catch { /* 读不出：按动过算 */ }
  }
  return 行们.some((r) => !抵.has(r.id));
}

type 一件 = { nextStepText: string | null; nextStepAt: Date | null };

/** 「留」指的那件；另记的计划被动过（完成、改期、转走、删了；系统只挪客户不算）回 null：计划归人管 */
async function 顶下的那件(tx: Prisma.TransactionClient, 留: 记下的["留"], 现文字: string | null): Promise<{ 件: 一件; 计划?: string } | null> {
  if (!留) return null;
  const 件 = (nextStepText: string | null): 一件 => ({ nextStepText, nextStepAt: 留.时间 ? new Date(留.时间) : null });
  if (!留.计划) return { 件: 件(留.同事 ? 现文字 : null) };
  const 计划 = await tx.followPlan.findUnique({ where: { id: 留.计划 }, select: { id: true, ...计划内容列 } });
  return 计划 && !计划.done && 计划版of(计划.id, 计划) === 留.计划版 ? { 件: 件(计划.subject), 计划: 计划.id } : null;
}

/** 这件是已删的沟通写的、之后没人动过：回那条沟通的「留」。还有没删的沟通写了同一份、认不出是谁写的、有人动过：回 null（这件还算数） */
async function 写它的已删(tx: Prisma.TransactionClient, projectId: string, x: 一件, 不算?: string): Promise<{ 留?: 记下的["留"] } | null> {
  if (!x.nextStepText && !x.nextStepAt) return null;
  const 指纹 = 下一步指纹(projectId, x);
  const 行们 = (await tx.auditLog.findMany({
    where: { entity: { in: ["FollowUp", "Project", "Customer"] }, detail: { contains: `"指纹":"${指纹}"` } },
    orderBy: { at: "desc" }, select: { at: true, detail: true },
  })).flatMap((r) => { const 记 = 读记(r.detail); return 记?.项目id === projectId && 记.指纹 === 指纹 ? [{ at: r.at, 记 }] : []; });
  if (!行们.length) return null;
  const 号们 = [...new Set(行们.flatMap(({ 记 }) => (记.沟通id ? [记.沟通id] : [])))];
  for (const 段 of 分片(号们)) if (await tx.followUp.count({ where: { id: { in: 段 }, deletedAt: null } })) return null;
  // 建项目带出的首条：日志里没有沟通 id，要确实看到它在回收站才算删了
  if (行们.some(({ 记 }) => !记.沟通id) && !(await tx.followUp.count({ where: { deletedAt: { not: null }, projectNode: { is: { projectId, withProjectCreate: true } } } }))) return null;
  if (await 有人动过(tx, projectId, 行们[0].at, 不算)) return null;
  const 号 = 行们[0].记.沟通id;
  if (!号) return {};
  // 30 分钟内改过这条的，最近一份日志上没有「留」，往前找
  const 它的 = await tx.auditLog.findMany({ where: { ...有记, entity: "FollowUp", entityId: 号 }, orderBy: { at: "desc" }, select: { detail: true } });
  return { 留: 它的.map((r) => 读记(r.detail)).find((记) => 记?.留 && 记.项目id === projectId && 记.沟通id === 号)?.留 };
}

/**
 * 写回某一件之前问：写它的沟通已经删了，就退到它顶下的那件，一直退到还在的；没有就是空。
 * 沿途退回的那几件，另记的计划由 收掉退回的计划 收。都在写回的同一个事务里
 */
export async function 退到还在的(tx: Prisma.TransactionClient, projectId: string, 起: 一件, 不算?: string): Promise<{ 件: 一件; 计划们: string[] }> {
  return 看全部(async () => {
    let 件 = 起;
    const 计划们: string[] = [], 看过 = new Set<string>();
    for (;;) {
      const 印 = 下一步指纹(projectId, 件);
      if (看过.has(印)) return { 件, 计划们 };
      看过.add(印);
      const 删了 = await 写它的已删(tx, projectId, 件, 不算);
      if (!删了) return { 件, 计划们 };
      const 退 = await 顶下的那件(tx, 删了.留, 件.nextStepText);
      if (退?.计划) 计划们.push(退.计划);
      件 = 退?.件 ?? { nextStepText: null, nextStepAt: null };
    }
  });
}

export async function 收掉退回的计划(tx: Prisma.TransactionClient, me: { id: string; name: string }, 计划们: readonly string[], summary: string) {
  for (const id of 计划们) {
    await tx.followPlan.delete({ where: { id } });
    await tx.auditLog.create({ data: { userId: me.id, userName: me.name, action: "delete", entity: "FollowPlan", entityId: id, summary } });
  }
}

/** 恢复一条沟通后问：删它时把项目的下一步一起清了、到现在还空着。下一步不带回，只提示重新填（T-1505） */
export async function 恢复后下一步空着(followUpId: string): Promise<boolean> {
  return 看全部(async () => {
    const 挂 = await prisma.followUpProject.findUnique({ where: { followUpId }, select: { project: { select: { id: true, nextStepText: true, nextStepAt: true, result: true } } } });
    const p = 挂?.project;
    if (!p || p.result || p.nextStepText || p.nextStepAt) return false;
    return (await prisma.auditLog.count({ where: { entity: "Project", entityId: p.id, AND: [{ detail: { contains: '"原因":"删沟通带走"' } }, { detail: { contains: `"沟通id":"${followUpId}"` } }] } })) > 0;
  });
}

/** 在删沟通的同一个事务里、标删除之前调（标了以后这条的挂项目行就被滤掉了）。清了回项目 id（调用方刷新页面用），没动回 null */
export async function 删沟通带走下一步(tx: Prisma.TransactionClient, me: { id: string; name: string }, f: { id: string; customerId: string; createdAt: Date }): Promise<string | null> {
  return 看全部(async () => {
    const 挂 = await tx.followUpProject.findUnique({ where: { followUpId: f.id }, select: { projectId: true, withProjectCreate: true } });
    if (!挂) return null;
    const { projectId } = 挂;
    // 首条沟通的那份记在建档日志上（项目或客户），日志里没有沟通 id
    const 建档日志 = [{ entity: "Project", entityId: projectId, action: { in: ["create", "share-confirm-ask"] } }, { entity: "Customer", entityId: f.customerId, action: "create" }];
    const 行们 = await tx.auditLog.findMany({
      where: { ...有记, OR: [{ entity: "FollowUp", entityId: f.id }, ...(挂.withProjectCreate ? 建档日志 : [])] },
      orderBy: { at: "desc" }, select: { at: true, detail: true },
    });
    const 份 = 行们.map((r) => ({ at: r.at, 记: 读记(r.detail) })).find(({ 记 }) => 记?.项目id === projectId && (记.沟通id ? 记.沟通id === f.id : 挂.withProjectCreate));
    if (!份?.记) return null;
    const { 时间, 指纹, 钥号 } = 份.记;
    const p = await tx.project.findUnique({ where: { id: projectId }, select: { name: true, nextStepText: true, nextStepAt: true } });
    if (!p || 指纹of(projectId, p.nextStepText || null, p.nextStepAt?.toISOString() ?? null) !== 指纹) return null;

    // 之后有人直接动过项目的下一步（待办上改时间、AI 计划卡）
    if (await 有人动过(tx, projectId, 份.at)) return null;
    // 同项目还有没删的沟通写了同一份（同一条重复记了两遍也算，不论先后）：算它的
    const 别的 = await tx.followUpProject.findMany({
      where: { projectId, followUpId: { not: f.id }, followUp: { deletedAt: null } },
      select: { followUpId: true, withProjectCreate: true, followUp: { select: { entMeta: { select: { nextAt: true } } } } },
    });
    if (别的.length) {
      const 列 = { entity: true, entityId: true, detail: true } as const;
      const 别的行 = [
        ...await 分段查(别的.map((x) => x.followUpId), (段) => tx.auditLog.findMany({ where: { entity: "FollowUp", entityId: { in: 段 }, OR: [有记, { detail: { contains: '"写了下一步":true' } }] }, select: 列 })),
        ...(别的.some((x) => x.withProjectCreate) ? await tx.auditLog.findMany({ where: { ...有记, OR: 建档日志 }, select: 列 }) : []),
      ];
      for (const x of 别的) {
        const 它的行 = 别的行.filter((r) => (r.entity === "FollowUp" ? r.entityId === x.followUpId : x.withProjectCreate));
        const 记们 = 它的行.map((r) => 读记(r.detail)).filter((y) => y?.项目id === projectId && (!y.沟通id || y.沟通id === x.followUpId));
        if (记们.some((y) => y!.指纹 === 指纹)) return null;
        // 时间一样、指纹是换密钥之前算的：比不出写的是不是同一份，不动
        if (记们.some((y) => y!.时间 === 时间 && y!.钥号 !== 钥号)) return null;
        // 首条沟通没有记录（上线前建的项目，日志没标写没写过下一步）：没存时间或时间一样都算拿不准，不动
        if (x.withProjectCreate && !记们.length && (!x.followUp.entMeta || (x.followUp.entMeta.nextAt?.toISOString() ?? null) === 时间)) return null;
        // 时间一样（或都没填时间、但标着写过下一步），却没有记下写的是什么：拿不准，不动
        const 同时间 = (x.followUp.entMeta?.nextAt?.toISOString() ?? null) === 时间;
        if (同时间 && (时间 || 它的行.length) && !记们.some((y) => y!.时间 === 时间)) return null;
      }
    }

    // 条件更新：这一刻文字、时间还都是这条的才清；别人刚改过就对不上，以别人的为准
    // 顶下过同事刚改的那件（T-1472）：退回那件。30 分钟内改过这条的，最近一份日志上没有「留」，往前找
    const 留 = 行们.map((r) => 读记(r.detail)).find((记) => 记?.留 && 记.项目id === projectId && 记.沟通id === f.id)?.留;
    const 顶 = await 顶下的那件(tx, 留, p.nextStepText);
    // 顶下的那件，写它的沟通也可能已经删了：接着往前退
    const 到 = 顶 && await 退到还在的(tx, projectId, 顶.件);
    const 退 = 到?.件;
    const 清 = await tx.project.updateMany({ where: { id: projectId, nextStepText: p.nextStepText, nextStepAt: p.nextStepAt }, data: { nextStepText: 退?.nextStepText ?? null, nextStepAt: 退?.nextStepAt ?? null } });
    if (!清.count) return null;
    if (顶 && 到) await 收掉退回的计划(tx, me, [...(顶.计划 ? [顶.计划] : []), ...到.计划们], `删沟通时把另记的跟进计划退回成项目「${p.name}」的下一步`);
    await tx.auditLog.create({ data: {
      userId: me.id, userName: me.name, action: "update", entity: "Project", entityId: projectId,
      summary: `项目「${p.name}」的下一步随删除的沟通一起${退?.nextStepText || 退?.nextStepAt ? "退回同事改的那件" : "清空"}${p.nextStepAt ? `（原定时间 ${时刻转北京墙钟(p.nextStepAt)}）` : ""}`,
      detail: JSON.stringify({ 原因: "删沟通带走", 沟通id: f.id, 下一步时间: { 原: 时间, 新: 退?.nextStepAt?.toISOString() ?? null } }),
    } });
    return projectId;
  });
}

/** 事指纹：卡片态里不存事情原文（里面可能有金额） */
export const 指纹 = (字: string | null) => createHash("sha256").update(字 ?? "").digest("hex").slice(0, 16);

/** 改前事 不带 = 只退日子（飞书）；带了 = 事和日子一起退（T-1463），改前可以是空 */
export type 一笔 = { 项目: string; 事指纹: string; 改后: string | null; 改前: string | null; 改前事?: string | null; 沟通?: string; 日志?: string };
/** 退到 = 实际写回的日子：写改前那件的沟通已删时不是改前（见 退到还在的） */
export type 退成了 = { ok: true; 名: string; 退到: string | null };
export type 退不了 = { ok: false; 因: "没了" | "公海" | "结束" | "转走" | "改过"; 现?: { at: Date | null; 事: string | null } };

/** 退一笔：项目还归我改、下一步还是改后那样才退；查和写在同一事务里，两边同时点只退一次 */
export async function 退一笔(me: { id: string; name: string; role: string }, org: Awaited<ReturnType<typeof 权限组织>>, 记: 一笔): Promise<退成了 | 退不了> {
  return 查完再写(async (tx): Promise<退成了 | 退不了> => {
    const q = await 看全部(() => tx.project.findUnique({ where: { id: 记.项目 }, select: { name: true, ownerId: true, pooledAt: true, result: true, nextStepAt: true, nextStepText: true } }));
    if (!q) return { ok: false, 因: "没了" };
    if (q.pooledAt) return { ok: false, 因: "公海" };
    if (q.result) return { ok: false, 因: "结束" };
    if (!能改项目下一步时间(me, q, org)) return { ok: false, 因: "转走" };
    if ((q.nextStepAt?.toISOString() ?? null) !== 记.改后 || 指纹(q.nextStepText) !== 记.事指纹) return { ok: false, 因: "改过", 现: { at: q.nextStepAt, 事: q.nextStepText } };
    const 前 = 记.改前 ? new Date(记.改前) : null;
    const { 件, 计划们 } = await 退到还在的(tx, 记.项目, { nextStepText: 记.改前事 !== undefined ? 记.改前事 : q.nextStepText, nextStepAt: 前 }, 记.日志);
    await tx.project.update({ where: { id: 记.项目 }, data: { nextStepText: 件.nextStepText, nextStepAt: 件.nextStepAt } });
    await 收掉退回的计划(tx, me, 计划们, `撤销时把另记的跟进计划退回成项目「${q.name}」的下一步`);
    if (记.沟通 && 记.改后) await tx.entFollowUpMeta.updateMany({ where: { followUpId: 记.沟通, nextAt: new Date(记.改后) }, data: { nextAt: 前 } });
    return { ok: true, 名: q.name, 退到: 件.nextStepAt?.toISOString() ?? null };
  });
}
