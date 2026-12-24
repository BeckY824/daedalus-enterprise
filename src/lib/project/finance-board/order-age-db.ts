/**
 * 从库里取判新老单的三个时刻（T-1056），结果直接喂 order-age.ts 是老单。批量取，查询分段。
 *   - 首次签约：最早一份合同的录入时刻（含作废）
 *   - 首次进订单：节点记录（kind=node）里最早一次进订单阶段
 *   - 没记到时刻但现在已在订单阶段或已签约（老数据）：记成最早，一律当老单。记录里最早一条本来就在订单阶段里挪的，进去的时刻一样算没记到
 * 开关关着不查库，三个时刻全空（是老单 对没有启用时间的一律回老单）。系统判定用，看全部、连回收站里的一起取
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import { 分段查 } from "@/lib/sql-chunk";
import { 签了合同 } from "@/lib/enterprise/project-merge";
import { 是交付 } from "@/lib/project/stage-dict";
import { 财务板块开着 } from "./switch";
import { 启用时间 } from "./settings";

export type 新老单时刻 = { 启用时间: Date | null; 首次签约: Date | null; 首次进订单: Date | null };
const 很早 = new Date(0);

export async function 取新老单时刻(projectIds: readonly string[]): Promise<Map<string, 新老单时刻>> {
  const ids = [...new Set(projectIds)];
  const 开 = 财务板块开着() ? await 启用时间() : null;
  const 出 = new Map<string, 新老单时刻>(ids.map((id) => [id, { 启用时间: 开, 首次签约: null, 首次进订单: null }]));
  if (!开) return 出;
  const 全 = <T,>(fn: () => Promise<T>) => 看全部(() => 看已删(fn));
  for (const r of await 分段查(ids, (s) => 全(() => prisma.entProjectContract.findMany({ where: { projectId: { in: s } }, select: { projectId: true, createdAt: true } })))) {
    const x = 出.get(r.projectId)!;
    if (!x.首次签约 || r.createdAt < x.首次签约) x.首次签约 = r.createdAt;
  }
  const 记过 = new Set<string>();
  for (const r of await 分段查(ids, (s) => 全(() => prisma.projectNodeLog.findMany({ where: { projectId: { in: s }, kind: "node", toPhase: "订单" }, orderBy: [{ at: "asc" }, { id: "asc" }], select: { projectId: true, at: true, fromPhase: true } })))) {
    if (记过.has(r.projectId)) continue;
    记过.add(r.projectId);
    出.get(r.projectId)!.首次进订单 = r.fromPhase === "订单" ? 很早 : r.at;
  }
  for (const p of await 分段查(ids, (s) => 全(() => prisma.project.findMany({ where: { id: { in: s } }, select: { id: true, phase: true, result: true, contractStatus: true, signDate: true } })))) {
    const x = 出.get(p.id)!;
    if (!x.首次进订单 && (p.phase === "订单" || 是交付(p.result))) x.首次进订单 = 很早;
    if (!x.首次签约 && !x.首次进订单 && (p.signDate || 签了合同(p))) x.首次签约 = 很早;
  }
  return 出;
}
