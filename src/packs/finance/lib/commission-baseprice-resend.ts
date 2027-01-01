/** 补底价提醒的存量补发（E-534），从 commission-db.ts 搬出 */
import { 分段查, 分片 } from "@/lib/sql-chunk"; import { 事务里读 } from "@/lib/pack-read";
import { 不催底价, 提醒补底价 } from "@/packs/finance/lib/commission-db";
import type { 包库型 } from "@/lib/pack-db";

/**
 * 存量补发（E-534）：当前在订单阶段、没填底价、负责人在职、且在 since（含）之后进入订单阶段的项目，各给负责人补一条同样的提醒（同 key，重跑不重复）。
 * 进入订单的时刻：ProjectNodeLog.at 里 kind=node、toPhase=订单、fromPhase 不是订单 的最近一条；没有这类记录（导入时就在订单）按 Project.createdAt。
 * 写 = false 只数不写。逐个项目调 逐行（项目 id、是否新记），脚本拿去写日志；返回 { 符合, 新记, 来源 }（来源 = 按进入时刻出处分组的条数）
 */
export async function 补发补底价提醒(
  db: 包库型<"财务">, 写: boolean, since: Date, 逐行?: (projectId: string, 新记: boolean) => void,
): Promise<{ 符合: number; 新记: number; 来源: { 节点记录: number; 创建时间: number } }> {
  if (!(since instanceof Date) || Number.isNaN(since.getTime())) throw new Error("补发补底价提醒：since 必须是有效日期");
  const 们 = await 事务里读("财务", "项目", db).project.findMany({
    where: { phase: "订单", deletedAt: null, pooledAt: null, awaitAssignAt: null, OR: [{ entCommission: null }, { entCommission: { is: { fixedAt: null, OR: [{ basePrice: null }, { basePrice: { lte: 0 } }] } } }] },
    select: { id: true, ownerId: true, createdAt: true, result: true, commissionOfflineSettledAt: true, commissionOfflinePendingAt: true }, orderBy: { id: "asc" },
  });
  const 在职 = new Set((await 分段查([...new Set(们.map((x) => x.ownerId))], (段) => 事务里读("财务", "人员", db).user.findMany({ where: { id: { in: 段 }, active: true }, select: { id: true } }))).map((u) => u.id));
  const 进订单 = new Map<string, Date>();
  for (const 段 of 分片(们.map((x) => x.id))) {
    const 组 = await 事务里读("财务", "项目", db).projectNodeLog.groupBy({
      by: ["projectId"], _max: { at: true },
      where: { projectId: { in: 段 }, kind: "node", toPhase: "订单", OR: [{ fromPhase: null }, { fromPhase: { not: "订单" } }] },
    });
    for (const g of 组) if (g._max.at) 进订单.set(g.projectId, g._max.at);
  }
  let 符合 = 0, 新记 = 0;
  const 来源 = { 节点记录: 0, 创建时间: 0 };
  for (const x of 们) {
    if (!在职.has(x.ownerId) || 不催底价(x)) continue;
    const 记 = 进订单.get(x.id);
    if ((记 ?? x.createdAt) < since) continue;
    符合++;
    if (记) 来源.节点记录++; else 来源.创建时间++;
    if (!写) { 逐行?.(x.id, false); continue; }
    const n = await 提醒补底价(db, x.id, { 补发: true, 不发本人: true });
    新记 += n;
    逐行?.(x.id, n > 0);
  }
  return { 符合, 新记, 来源 };
}
