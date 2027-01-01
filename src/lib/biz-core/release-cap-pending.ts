/** 挂着待审批放回的项目（从 enterprise/release-cap 拆下来，持有上限要用，T-1798） */
import { type Prisma } from "@/generated/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 项目不在公海 } from "@/lib/project-core/pool-cond";

/**
 * 挂审批那一刻线索归谁（T-0945）：占额度们 存在 opts.原负责人。上级能代下属退，申请人不一定是负责人，离没离开名下、批准时放不放都比这个。
 * T-0945 以前挂的行没存 = null
 */
export function 提交时负责人(opts: string | null): string | null {
  try {
    const v = (JSON.parse(opts ?? "null") as { 原负责人?: unknown } | null)?.原负责人;
    return typeof v === "string" && v ? v : null;
  } catch { return null; }
}
/** 这行算谁名下的线索：提交时的负责人；旧行没存的按申请人 */
export const 行主 = (r: { userId: string; opts: string | null }): string => 提交时负责人(r.opts) ?? r.userId;
export type 项目库 = Pick<Prisma.TransactionClient, "entReleaseCap" | "project">;
export type 客户项目库 = Pick<Prisma.TransactionClient, "entReleaseCap" | "project" | "customer">;
export async function 在看全部<T>(fn: () => Promise<T>): Promise<T> {
  const { 看全部 } = await import("@/lib/team-scope");
  return 看全部(fn);
}
/**
 * （下面说的「申请人名下」：上级代退的按提交时的负责人算，见 行主，T-0945）
 * 挂着待审批的项目 id（E-615）：申请人名下待审批的项目本身（项目负责人 = 申请人）+ 待审批客户（客户负责人 = 申请人）名下、
 * 申请人负责的还没进公海的项目。目标已不在申请人名下的不算（转走了、进公海了，见 清理离开名下的待审批）。
 * 这些线索「退出超时计时、不计持有」：超时扫描（reply-overdue 链上的）、持有数（project/db 持有数）都排除它们；
 * 批准进公海、驳回（从驳回时刻起重新计时，见 重计时刻们）、作废后恢复。userId 给了只看他名下的
 */
export async function 待审批的项目ids(db: 客户项目库 | 项目库, userId?: string): Promise<string[]> {
  const 行 = (await db.entReleaseCap.findMany({ where: { status: "待审批" }, select: { userId: true, kind: true, targetId: true, opts: true } })).filter((r) => !userId || 行主(r) === userId);
  if (!行.length) return [];
  return 在看全部(async () => {
    const 出 = new Set<string>();
    const 项目行 = 行.filter((r) => r.kind === "project");
    if (项目行.length) {
      const 负责 = new Map((await db.project.findMany({ where: { id: { in: 项目行.map((r) => r.targetId) }, ...项目不在公海 }, select: { id: true, ownerId: true } })).map((p) => [p.id, p.ownerId]));
      for (const r of 项目行) if (负责.get(r.targetId) === 行主(r)) 出.add(r.targetId);
    }
    const 客户行 = 行.filter((r) => r.kind === "customer");
    if (客户行.length) {
      const 归 = new Map((await (db as 客户项目库).customer.findMany({ where: { id: { in: 客户行.map((r) => r.targetId) } }, select: { id: true, salesOwnerId: true } })).map((c) => [c.id, c.salesOwnerId]));
      const 有效 = 客户行.filter((r) => 归.get(r.targetId) === 行主(r));
      if (有效.length) {
        const 人 = new Map<string, Set<string>>();
        for (const r of 有效) 人.set(r.targetId, (人.get(r.targetId) ?? new Set()).add(行主(r)));
        for (const p of await db.project.findMany({ where: { customerId: { in: [...人.keys()] }, ...项目不在公海 }, select: { id: true, customerId: true, ownerId: true } })) if (人.get(p.customerId)?.has(p.ownerId)) 出.add(p.id);
      }
    }
    return [...出];
  });
}
