/** 财务提醒共用：项目还催不催（丢单、取消、退回商机的停）。发提醒的钟和铃铛「要处理」同一个判断 */
import { 读项目 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { 分段查 } from "@/lib/sql-chunk";
import { 发货停了 } from "@/packs/finance/lib/board/shipment-gate";

const prisma = 包库("财务");

export const 项目列 = {
  id: true, name: true, ownerId: true, phase: true, pooledAt: true, result: true, exceptionCategoryId: true, acceptancePassed: true, settleStatus: true,
} as const;
export type 项目 = { id: string; name: string; ownerId: string; phase: string; pooledAt: Date | null; result: string | null; exceptionCategoryId: string | null; acceptancePassed: boolean; settleStatus: string | null };
export type 钱行 = { platformOrder: boolean; cancelStatus: string | null; cancelKeepAmount: number | null; actualSettledAt: Date | null };

/** 丢单、取消的停；取消金额核过且约定留下钱的照常；「项目停滞」这类不算取消 */
export function 停了(p: 项目, f: 钱行 | undefined): boolean {
  // 丢单、流失一律不催，核过留下多少也不催
  if (p.result === "丢单" || p.result === "线索流失") return true;
  if (f?.cancelStatus) return !(f.cancelStatus === "已核" && (f.cancelKeepAmount ?? 0) > 0);
  // 转了纠纷取消 / 作废、财务还没核取消金额：确认前停提醒。类别 id 同 project/db.ts 默认异常类别id
  return p.result === "异常状态" && (p.exceptionCategoryId === "dispute-cancel" || p.exceptionCategoryId === "void");
}

/** 发货的事还在走的项目。取消的一律停；退回商机、标了异常的和发货页同一个判断，点开办不了就不催 */
export async function 在走的项目(全: readonly string[]): Promise<Map<string, 项目>> {
  const ids = [...new Set(全)];
  const [项目们, 钱们] = await Promise.all([
    分段查(ids, (段) => 读项目("财务").project.findMany({ where: { id: { in: 段 } }, select: 项目列 })),
    分段查(ids, (段) => prisma.entProjectFinance.findMany({ where: { projectId: { in: 段 } } })),
  ]);
  return new Map(项目们.filter((p) => { const f = 钱们.find((x) => x.projectId === p.id); return !f?.cancelStatus && !停了(p, f) && !发货停了(p); }).map((p) => [p.id, p]));
}
