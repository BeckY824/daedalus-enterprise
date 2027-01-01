/** 点「已签收」时改了项目的物流状态（T-1879）：记下原值，撤签收照它退。记在操作日志里，写法同 shipment-ship-before */
import { 记操作, 查操作 } from "@/lib/pack-write/notice";
import { 改项目 } from "@/lib/pack-write/project";
import { 看全部 } from "@/lib/team-scope"; import { 事务里读 } from "@/lib/pack-read";
import type { 包库型 } from "@/lib/pack-db";

/** 签于 = 这次点的时刻（毫秒） */
export type 签前 = { 单号: string; 签于: number; 原: string | null; 写: string };
const 记号 = "shipment-signed-before";
type 事务 = 包库型<"财务">;

export async function 签收写物流(tx: 事务, me: { id: string; name: string }, projectId: string, 单号: string, 签于: Date, 写: string) {
  const { logisticsStatus: 原 } = await 看全部(() => 事务里读("财务", "项目", tx).project.findUniqueOrThrow({ where: { id: projectId }, select: { logisticsStatus: true } }));
  await 改项目("财务", tx, projectId, { logisticsStatus: 写 });
  if (原 !== 写) await 记签前(tx, me, projectId, { 单号, 签于: 签于.getTime(), 原, 写 });
}

export const 记签前 = (tx: 事务, me: { id: string; name: string }, projectId: string, x: 签前) =>
  记操作("财务", tx, { userId: me.id, userName: me.name, action: 记号, entity: "Project", entityId: projectId, summary: "记下点「已签收」之前的物流状态", detail: JSON.stringify(x) });

/** 新的在前 */
export async function 签前们(tx: 事务, projectId: string): Promise<签前[]> {
  const 行 = await 看全部(() => 查操作("财务", tx, { where: { action: 记号, entity: "Project", entityId: projectId }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { detail: true } }));
  return 行.map((x) => JSON.parse(x.detail!) as 签前);
}
