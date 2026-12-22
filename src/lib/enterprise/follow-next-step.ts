/**
 * 删沟通带走下一步（T-0788）：项目现在的下一步确实是这条沟通带出来的、之后没人改过，删这条时一并清空。
 * 删沟通、AI 卡撤销沟通都走 deleteFollowUp，判断只写在这里。不回填更早的下一步；回收站恢复这条沟通时不带回。
 *
 * 怎么认：写下一步的那几处在操作日志 detail 里记「带出下一步」（项目、文字、时间；没加列）。删时取这条最近一份，
 * 文字和时间都要和项目上现在的一字不差。认不出的一律不动：没有这份记录的老沟通、只写了时间而文字是更早留下的、
 * 之后有人动过项目下一步（哪怕又改回一样的）、后面还有没删的沟通写了同一份。
 */
import type { Prisma } from "@/generated/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 时刻转北京墙钟 } from "@/lib/project/time-fields";

type 下一步 = { nextStepText?: string | null; nextStepAt?: Date | null };

/**
 * 拼进日志 detail 的那一格；没写下一步 = 空。followUpId 不给 = 建项目带出的首条沟通（按 withProjectCreate 认）。
 * 键名以 id 结尾：操作记录页展开明细时整行隐藏（audit-detail.ts）
 */
export function 带出下一步(projectId: string | null | undefined, x: 下一步 | null | undefined, followUpId?: string) {
  if (!projectId || !x || (!x.nextStepText && !x.nextStepAt)) return {};
  return { 带出下一步: { 项目id: projectId, ...(followUpId ? { 沟通id: followUpId } : {}), 文字: x.nextStepText || null, 时间: x.nextStepAt?.toISOString() ?? null } };
}

type 记下的 = { 项目id: string; 沟通id?: string; 文字: string | null; 时间: string | null };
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
    const 行们 = await tx.auditLog.findMany({
      where: { ...有记, OR: [
        { entity: "FollowUp", entityId: f.id },
        ...(挂.withProjectCreate ? [{ entity: "Project", entityId: projectId, action: { in: ["create", "share-confirm-ask"] } }, { entity: "Customer", entityId: f.customerId, action: "create" }] : []),
      ] },
      orderBy: { at: "desc" }, select: { at: true, detail: true },
    });
    const 份 = 行们.map((r) => ({ at: r.at, 记: 读记(r.detail) })).find(({ 记 }) => 记?.项目id === projectId && (记.沟通id ? 记.沟通id === f.id : 挂.withProjectCreate));
    if (!份?.记) return null;
    const { 文字 } = 份.记;
    const 时间 = 份.记.时间 ? new Date(份.记.时间) : null;

    // 之后有人直接动过项目的下一步（待办上改时间、AI 计划卡）
    if (await tx.auditLog.count({ where: { entity: "Project", entityId: projectId, action: "update", at: { gte: 份.at }, detail: { contains: '"下一步时间":' } } })) return null;
    // 后面还有没删的沟通写了同一份：算它的
    const 后来 = await tx.followUpProject.findMany({
      where: { projectId, followUpId: { not: f.id }, followUp: { deletedAt: null, createdAt: { gte: f.createdAt } } },
      select: { followUpId: true, followUp: { select: { entMeta: { select: { nextAt: true } } } } },
    });
    if (时间 && 后来.some((x) => x.followUp.entMeta?.nextAt?.getTime() === 时间.getTime())) return null;
    if (后来.length) {
      const 后记 = await tx.auditLog.findMany({ where: { ...有记, entity: "FollowUp", entityId: { in: 后来.map((x) => x.followUpId) } }, select: { detail: true } });
      if (后记.some((r) => { const y = 读记(r.detail); return y?.项目id === projectId && y.文字 === 文字 && y.时间 === 份.记!.时间; })) return null;
    }

    // 条件更新：这一刻文字、时间还都是这条的才清；别人刚改过就对不上，以别人的为准
    const 清 = await tx.project.updateMany({ where: { id: projectId, nextStepText: 文字, nextStepAt: 时间 }, data: { nextStepText: null, nextStepAt: null } });
    if (!清.count) return null;
    const p = await tx.project.findUnique({ where: { id: projectId }, select: { name: true } });
    await tx.auditLog.create({ data: {
      userId: me.id, userName: me.name, action: "update", entity: "Project", entityId: projectId,
      summary: `项目「${p?.name ?? ""}」的下一步随删除的沟通一起清空（原来是：${[文字, 时间 && 时刻转北京墙钟(时间)].filter(Boolean).join("，")}）`,
      detail: JSON.stringify({ 原因: "删沟通带走", 沟通id: f.id, 下一步: { 原: 文字, 新: null }, 下一步时间: { 原: 份.记.时间, 新: null } }),
    } });
    return projectId;
  });
}
