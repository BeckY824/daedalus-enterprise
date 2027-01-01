/**
 * 导入单不计提成（T-1143，Even E-726：订单阶段成交即计、导入单不计）。
 * 认法：最近一次「进到订单阶段」的节点记录带 导入进订单记号（经导入改进订单，或导入时直接建在订单阶段）。
 * 手动进订单的不带记号；之后再导入补字段不会写进订单记录，照常计。历史老单没有记号，仍按线下结清 / 待判定打标走。
 */
import type { 包库型 } from "@/lib/pack-db"; import { 事务里读 } from "@/lib/pack-read";
import type { Prisma } from "@/generated/prisma";
import { 分段查 } from "@/lib/sql-chunk";

import { 导入进订单记号 } from "@/lib/project-core/settle-words";
export { 导入进订单记号 };

const 进订单的记录 = { kind: "node", toPhase: "订单", OR: [{ fromPhase: null }, { fromPhase: { not: "订单" } }] } satisfies Prisma.ProjectNodeLogWhereInput;
const 新的在前 = [{ at: "desc" }, { id: "desc" }] satisfies Prisma.ProjectNodeLogOrderByWithRelationInput[];

/** 一批单里哪些是导入单不计：一次查完，认法同 是导入单不计（每单看最近一条） */
export async function 导入单不计的(db: Pick<包库型<"财务">, "projectNodeLog">, ids: string[]): Promise<Set<string>> {
  const 条们 = await 分段查(ids, (段) => 事务里读("财务", "项目", db).projectNodeLog.findMany({ where: { projectId: { in: 段 }, ...进订单的记录 }, orderBy: 新的在前, select: { projectId: true, reason: true } }));
  const 看过 = new Set<string>(), 不计 = new Set<string>();
  for (const 条 of 条们) {
    if (看过.has(条.projectId)) continue;
    看过.add(条.projectId);
    if (条.reason === 导入进订单记号) 不计.add(条.projectId);
  }
  return 不计;
}

export async function 是导入单不计(db: Pick<包库型<"财务">, "projectNodeLog">, projectId: string): Promise<boolean> {
  const 条 = await 事务里读("财务", "项目", db).projectNodeLog.findFirst({
    where: { projectId, ...进订单的记录 },
    orderBy: 新的在前,
    select: { reason: true },
  });
  return 条?.reason === 导入进订单记号;
}
