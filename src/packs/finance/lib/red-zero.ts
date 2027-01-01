/** 红冲到 0 的项目（T-1056）。服务端专用 */
import type { PrismaClient } from "@/generated/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 发票合计生效, 口径 } from "@/lib/project-core/proof-switch";
import { 已开票合计of } from "@/lib/project-core/proof-rules";

/** 红字发票把已开票合计冲到 0 以下的项目（开票条件 用；和页面同一把尺 已开票合计of）。没有红字票只查一句 */
export async function 红冲清零号们(db: { entProjectInvoice: PrismaClient["entProjectInvoice"] }): Promise<string[]> {
  if (!发票合计生效()) return [];
  const 红 = await db.entProjectInvoice.findMany({ where: { voidedAt: null, amount: { lt: 0 } }, select: { projectId: true } });
  if (!红.length) return [];
  const 行们 = await 分段查([...new Set(红.map((r) => r.projectId))], (段) => db.entProjectInvoice.findMany({ where: { projectId: { in: 段 }, voidedAt: null }, select: { projectId: true, amount: true, currency: true, project: { select: { currency: true, contractCurrency: true } } } }));
  const 按项目 = new Map<string, typeof 行们>();
  for (const i of 行们) (按项目.get(i.projectId) ?? 按项目.set(i.projectId, []).get(i.projectId)!).push(i);
  return [...按项目].filter(([, 们]) => 已开票合计of(null, 们, 们[0].project.contractCurrency || 们[0].project.currency, 口径.发票录金额).数! <= 0).map(([id]) => id);
}
