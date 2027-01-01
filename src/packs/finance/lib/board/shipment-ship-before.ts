/** 点「已发货」时带出去了什么（T-1386）：撤回时照它还原。记在操作日志里，写法同 shipment-ready-before */
import { 查操作, 记操作 } from "@/lib/pack-write/notice";
import { 看全部 } from "@/lib/team-scope"; import { 事务里读 } from "@/lib/pack-read";
import { 读备着的货, type 备着的 } from "@/packs/finance/lib/board/shipment-gate";
import { 写项目货 } from "@/packs/finance/lib/board/shipment-write";
import type { 签前 } from "@/packs/finance/lib/board/shipment-sign-before";
import type { 包库型 } from "@/lib/pack-db";

export type 项目货 = { logisticsStatus: string | null; trackingNo: string | null };
/** 发于 = 这次点的时刻（毫秒） */
export type 发前 = { 单号: string; 发于: number; 原: 项目货; 写: 项目货; 备着: 备着的 | null };
const 记号 = "shipment-shipped-before";
type 事务 = 包库型<"财务">;

/** 写项目之前读 */
export async function 读发前(tx: 事务, projectId: string): Promise<{ 原: 项目货; 备着: 备着的 | null }> {
  const 原 = await 看全部(() => 事务里读("财务", "项目", tx).project.findUniqueOrThrow({ where: { id: projectId }, select: { logisticsStatus: true, trackingNo: true } }));
  const 记 = await 读备着的货(tx, projectId);
  return { 原, 备着: 记 && { 货: 记.货, 单: 记.单 } };
}

/** 写项目上的物流状态、单号，同时记下原值 */
export async function 写并记发前(tx: 事务, me: { id: string; name: string }, projectId: string, x: Omit<发前, "写">, 写: 项目货) {
  await 写项目货(tx, projectId, 写);
  await 记操作("财务", tx, { userId: me.id, userName: me.name, action: 记号, entity: "Project", entityId: projectId, summary: "记下点「已发货」之前的物流状态", detail: JSON.stringify({ ...x, 写 }) });
}

export async function 发前们(tx: 事务, projectId: string): Promise<发前[]> {
  const 行 = await 看全部(() => 查操作("财务", tx, { where: { action: 记号, entity: "Project", entityId: projectId }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { detail: true } }));
  return 行.map((x) => JSON.parse(x.detail!) as 发前);
}

export const 货同 = (a: 项目货, b: 项目货) => a.logisticsStatus === b.logisticsStatus && a.trackingNo === b.trackingNo;

/**
 * 这一批该还原成什么：它记下的「原」如果是另一批写的、而那一次发货已经不作数（撤回 / 取消了），顺着往回找。
 * 在发 = 现在还算数的发货（单号 → 发货时刻毫秒）；签们、在签同理：「原」是已经撤掉的签收写的，退到那次签收之前（T-1879）
 */
export function 追原(这: 发前, 全: readonly 发前[], 在发: ReadonlyMap<string, number>, 签们: readonly 签前[] = [], 在签: ReadonlyMap<string, number> = new Map()): 项目货 {
  let 原 = 这.原, 于 = 这.发于;
  for (;;) {
    const 前 = 全.filter((r) => r.发于 < 于 && 在发.get(r.单号) !== r.发于 && 货同(r.写, 原)).sort((a, b) => b.发于 - a.发于)[0];
    if (!前) {
      const 签 = 签们.filter((r) => r.签于 < 于 && r.写 === 原.logisticsStatus).sort((a, b) => b.签于 - a.签于);
      if (!签.length || 签.some((r) => 在签.get(r.单号) === r.签于)) return 原;
      原 = { ...原, logisticsStatus: 签[0].原 };
      于 = 签[0].签于;
      continue;
    }
    原 = 前.原;
    于 = 前.发于;
  }
}
