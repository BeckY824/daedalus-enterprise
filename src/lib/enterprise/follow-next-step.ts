/**
 * 删沟通带走下一步（T-0788）：项目现在的下一步确实是这条沟通带出来的、之后没人改过，删这条时一并清空。
 * 删沟通、AI 卡撤销沟通都走 deleteFollowUp，判断只写在这里。不回填更早的下一步；回收站恢复这条沟通时不带回。
 *
 * 怎么认：写下一步的那几处在操作日志 detail 里记「带出下一步」（项目、时间、指纹；没加列）。删时取这条最近一份，
 * 和项目上现在的文字、时间算出来的指纹比，要一字不差。认不出的一律不动：没有这份记录的老沟通、只写了时间而文字是更早留下的、
 * 之后有人动过项目下一步（哪怕又改回一样的）、同项目还有没删的沟通（不论先后，含首条）写了同一份。
 * 日志不留下一步原文：客户转走、进公海后，看得到日志的人不一定还能看这个客户。
 */
import { createHmac } from "node:crypto";
import type { Prisma } from "@/generated/prisma";
import { readSecretStrict } from "@/lib/secret";
import { 分段查 } from "@/lib/sql-chunk";
import { 看全部 } from "@/lib/team-scope";
import { 时刻转北京墙钟 } from "@/lib/project/time-fields";

type 下一步 = { nextStepText?: string | null; nextStepAt?: Date | null };

/** 写和比都用这一个。带服务端密钥、项目编号和时间：常见短句拿去逐个试也对不出原文 */
const 指纹of = (projectId: string, 文字: string | null, 时间: string | null) =>
  createHmac("sha256", readSecretStrict()).update(`follow-next-step:${JSON.stringify([projectId, 时间, 文字])}`).digest("hex");

/** 哪把密钥算的：换过 AUTH_SECRET 以后，旧指纹对不上不等于写的是别的事 */
const 钥号of = () => createHmac("sha256", readSecretStrict()).update("follow-next-step:key").digest("hex").slice(0, 8);

/**
 * 拼进日志 detail 的那一格；没写下一步 = 空。followUpId 不给 = 建项目带出的首条沟通（按 withProjectCreate 认）。
 * 只给程序认，操作记录页展开明细时整格不显示（audit-detail.ts）
 */
export function 带出下一步(projectId: string | null | undefined, x: 下一步 | null | undefined, followUpId?: string) {
  if (!projectId || !x || (!x.nextStepText && !x.nextStepAt)) return {};
  const 时间 = x.nextStepAt?.toISOString() ?? null;
  return { 带出下一步: { 项目id: projectId, ...(followUpId ? { 沟通id: followUpId } : {}), 时间, 指纹: 指纹of(projectId, x.nextStepText || null, 时间), 钥号: 钥号of() } };
}

type 记下的 = { 项目id: string; 沟通id?: string; 时间: string | null; 指纹: string; 钥号?: string };
const 有记 = { detail: { contains: '"带出下一步":' } };
function 读记(detail: string | null): 记下的 | null {
  try { return (JSON.parse(detail ?? "null") as { 带出下一步?: 记下的 } | null)?.带出下一步 ?? null; } catch { return null; }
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
    if (await tx.auditLog.count({ where: { entity: "Project", entityId: projectId, action: "update", at: { gte: 份.at }, detail: { contains: '"下一步时间":' } } })) return null;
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
    const 清 = await tx.project.updateMany({ where: { id: projectId, nextStepText: p.nextStepText, nextStepAt: p.nextStepAt }, data: { nextStepText: null, nextStepAt: null } });
    if (!清.count) return null;
    await tx.auditLog.create({ data: {
      userId: me.id, userName: me.name, action: "update", entity: "Project", entityId: projectId,
      summary: `项目「${p.name}」的下一步随删除的沟通一起清空${p.nextStepAt ? `（原定时间 ${时刻转北京墙钟(p.nextStepAt)}）` : ""}`,
      detail: JSON.stringify({ 原因: "删沟通带走", 沟通id: f.id, 下一步时间: { 原: 时间, 新: null } }),
    } });
    return projectId;
  });
}
