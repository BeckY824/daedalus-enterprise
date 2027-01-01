/**
 * 企业版项目合并（合并客户第二批 2a）· 合并之后 30 天内的保护：别的入口问这里，项目在不在一张没撤回、没过期的项目合并单里。
 *
 * 单独一个小文件，只引 Prisma 类型：改节点（lib/project/db.ts）、线索验证、项目换客户都引它，不能把合并本身那一大串依赖带进去（会成环）。
 *   - 被并掉的项目：重启、改结局、线索验证改判、换客户都拦，提示「已并入 → 留下的项目，要动先撤回合并」
 *   - 还没了结（待确认 / 执行中、没到期）的跨负责人合并申请：被并、留下两头都拦换客户（换走了确认时一定失效，T-0767）。撤销换客户同一套拦法
 *   - 留下的项目：只拦换客户（换走了两个项目就不在同一位客户名下，撤回时沟通会回到另一位客户的项目上）
 * 过了 30 天不能撤，也就不再拦（规划「合并之后 30 天内的保护」，我方定）。不是企业版一律不拦
 */
import type { Prisma } from "@/generated/prisma";
import { 有规矩 } from "@/lib/house-rules";
import { 回收站保留天数 } from "@/lib/biz-core/soft-delete-core";

import { 还没到期条件 } from "@/lib/biz-core/merge-expiry";
import { 项目单, 单已合并 } from "@/lib/biz-core/merge-kinds";
/** 合并单 kind：项目合并（同一张 EntCustomerMerge，fromId / intoId 是项目 id）；取值在 merge-kinds.ts */
export { 项目单 };
/** 项目合并单撤回期限（天）：同客户合并 */
export const 项目合并撤回天数 = 回收站保留天数;
/**
 * 项目合并写给被并项目的那条线索验证痕的步骤名（EntLeadVerifyLog.step，verdict「无效」）。放这里不放 project-merge.ts：
 * lead-verify-guard 的复核判死拦要引它（和「销售初判」一样不算复核终局，过了 30 天保护能重启），引 project-merge.ts 会成环
 */
export const 项目合并验证步 = "项目合并";

type 读单 = Pick<Prisma.TransactionClient, "entCustomerMerge">;
export type 在合并单里 = { mergeId: string; 被并: string; 留下: string; 留下名: string; 被并名: string; at: Date };

const 期限起 = (现在: Date) => new Date(现在.getTime() - 项目合并撤回天数 * 86_400_000);

function 留下名of(detail: string): string {
  try {
    const v = (JSON.parse(detail) as { 留下名?: unknown }).留下名;
    return typeof v === "string" ? v : "";
  } catch { return ""; }
}

/**
 * 这几个项目所在的、没撤回、没过 30 天的项目合并单（被并的或留下的都算），按项目 id 分：
 * 一个项目同时是一张单的留下、另一张的被并时，被并那张优先（被并掉的拦得更多）
 */
export async function 项目合并单们(db: 读单, projectIds: readonly string[], 现在: Date = new Date()): Promise<Map<string, 在合并单里 & { 我是: "被并" | "留下" }>> {
  const 出 = new Map<string, 在合并单里 & { 我是: "被并" | "留下" }>();
  if (!有规矩("查重合并") || !projectIds.length) return 出;
  const ids = [...new Set(projectIds)];
  const 们 = await db.entCustomerMerge.findMany({
    where: { kind: 项目单, status: 单已合并, at: { gte: 期限起(现在) }, OR: [{ fromId: { in: ids } }, { intoId: { in: ids } }] },
    orderBy: { at: "desc" },
    select: { id: true, fromId: true, intoId: true, fromName: true, detail: true, at: true },
  });
  for (const m of 们) {
    const 单 = { mergeId: m.id, 被并: m.fromId, 留下: m.intoId, 留下名: 留下名of(m.detail), 被并名: m.fromName, at: m.at };
    if (ids.includes(m.fromId)) 出.set(m.fromId, { ...单, 我是: "被并" });
    if (ids.includes(m.intoId) && 出.get(m.intoId)?.我是 !== "被并") 出.set(m.intoId, { ...单, 我是: "留下" });
  }
  return 出;
}

export const 已并入拦话 = (留下名: string) => `这个项目已并入${留下名 ? `「${留下名}」` : "另一个项目"}，要动先撤回合并`;
export const 留下换客户拦话 = (被并名: string) =>
  `${被并名 ? `「${被并名}」` : "另一个项目"}并进了这个项目，换客户前先撤回那次合并（换走了两个项目就不在同一位客户名下，撤回会对不上）`;

/** 被并掉的项目（30 天内）：重启、改结局、线索验证改判拦下的那句；不在单里 null */
export async function 被并项目拦(db: 读单, projectId: string, 现在: Date = new Date()): Promise<string | null> {
  const 单 = (await 项目合并单们(db, [projectId], 现在)).get(projectId);
  return 单?.我是 === "被并" ? 已并入拦话(单.留下名) : null;
}

export const 合并申请待确认话 = "这个项目有一张等确认的合并申请，换客户前先找发起人撤回，或请系统管理员作废";
export const 合并申请执行中话 = "这个项目的合并申请正在执行，等它有了结果、刷新后再换客户";

/** 项目换客户、撤销换客户：被并掉的、留下的（30 天内）都拦，有没了结的合并申请（两头都算）也拦；都没有 null。是不是企业版由调用方先判 */
export async function 换客户合并拦(db: 读单 & Pick<Prisma.TransactionClient, "entProjectMergeRequest">, projectId: string, 现在: Date = new Date()): Promise<string | null> {
  const 单 = (await 项目合并单们(db, [projectId], 现在)).get(projectId);
  if (!单) {
    const 申请 = await db.entProjectMergeRequest.findFirst({
      where: { status: { in: ["待确认", "执行中"] }, ...还没到期条件(现在), OR: [{ fromProjectId: projectId }, { intoProjectId: projectId }] },
      select: { status: true },
    });
    return !申请 ? null : 申请.status === "执行中" ? 合并申请执行中话 : 合并申请待确认话;
  }
  return 单.我是 === "被并" ? 已并入拦话(单.留下名) : 留下换客户拦话(单.被并名);
}

/** 合并单明细「改指」里老系统对照那一组的键（同 project-merge.ts 挪表 entExternalRef.targetId） */
const 对照改指键 = "entExternalRef.targetId";
/** 同步碰到被项目合并改指过的老商机对照：整条记冲突、不写，冲突里这句说明（导入页冲突列表照写） */
export const 对照已随合并话 = (留下名: string) =>
  `这条老商机已随项目合并并入${留下名 ? `「${留下名}」` : "另一个项目"}，原系统这次的改动没有写，请人工核`;

/**
 * 老系统对照（EntExternalRef）是不是被一张没撤回的项目合并单改指过（明细「改指」里有这个对照 id）：是 → 留下的项目名，不是 null。
 * 不按 30 天算：过了 30 天合并就定了，对照照样指着留下的项目，原系统再同步过来照「我们没动过」覆盖一样会出错。
 * 先用 detail 文本含这个 id 粗筛（cuid 不会撞），再解开明细核一遍。不是企业版 null
 */
export async function 对照被项目合并改指(db: 读单, refId: string): Promise<{ 留下名: string } | null> {
  if (!有规矩("查重合并") || !refId) return null;
  const 们 = await db.entCustomerMerge.findMany({
    where: { kind: 项目单, status: 单已合并, detail: { contains: refId } },
    orderBy: { at: "desc" },
    select: { detail: true },
  });
  for (const m of 们) {
    try {
      const 改指 = (JSON.parse(m.detail) as { 改指?: Record<string, unknown> }).改指?.[对照改指键];
      if (Array.isArray(改指) && 改指.includes(refId)) return { 留下名: 留下名of(m.detail) };
    } catch { /* 明细读不出来的单不算 */ }
  }
  return null;
}
