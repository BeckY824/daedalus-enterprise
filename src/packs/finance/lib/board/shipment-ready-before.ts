/** 点「货已备好」之前项目备货状态、备着的货是什么（T-1194）：撤销时照它还原。记在操作日志里 */
import { 查一条操作, 记操作 } from "@/lib/pack-write/notice";
import { 看全部 } from "@/lib/team-scope"; import { 事务里读 } from "@/lib/pack-read";
import { 读备着的货, type 备着的 } from "@/packs/finance/lib/board/shipment-gate";
import type { 包库型 } from "@/lib/pack-db";

export type 点前 = { 备货: string | null; 备着: 备着的 | null };
const 记号 = "shipment-ready-before";
type 事务 = 包库型<"财务">;
const 头 = (单号: string) => JSON.stringify({ 单号 }).slice(0, -1) + ",";

export async function 读点前(tx: 事务, projectId: string): Promise<点前> {
  const p = await 看全部(() => 事务里读("财务", "项目", tx).project.findUnique({ where: { id: projectId }, select: { stockStatus: true } }));
  const 记 = await 读备着的货(tx, projectId);
  return { 备货: p?.stockStatus ?? null, 备着: 记 && { 货: 记.货, 单: 记.单 } };
}

export const 记点前 = (tx: 事务, me: { id: string; name: string }, projectId: string, 单号: string, 前: 点前) =>
  记操作("财务", tx, { userId: me.id, userName: me.name, action: 记号, entity: "Project", entityId: projectId, summary: "记下点「货已备好」之前的备货状态", detail: JSON.stringify({ 单号, ...前 }) });

/** 最后一次点之前的；没记过（上线前点的）= null */
export async function 找点前(tx: 事务, projectId: string, 单号: string): Promise<点前 | null> {
  const 行 = await 看全部(() => 查一条操作("财务", tx, { where: { action: 记号, entity: "Project", entityId: projectId, detail: { startsWith: 头(单号) } }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { detail: true } }));
  return 行 && (JSON.parse(行.detail!) as 点前);
}
