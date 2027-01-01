/** 点「已发货」时带出去了什么（T-1386）：撤回时照它还原。记在操作日志里，写法同 shipment-ready-before */
import { 查操作, 记操作 } from "@/lib/pack-write/notice";
import { 看全部 } from "@/lib/team-scope"; import { 事务里读 } from "@/lib/pack-read";
import { 读备着的货, type 备着的 } from "@/packs/finance/lib/board/shipment-gate";
import { 写项目货 } from "@/packs/finance/lib/board/shipment-write";
import { 谁写的, 同签, type 签前, type 签号 } from "@/packs/finance/lib/board/shipment-sign-before";
import type { 包库型 } from "@/lib/pack-db";

export type 项目货 = { logisticsStatus: string | null; trackingNo: string | null };
/** 发于 = 这次点的时刻（毫秒）；签自 = 「原」是哪次签收写的，见 谁写的（早先的记录没有这一格） */
export type 发前 = { 单号: string; 发于: number; 原: 项目货; 写: 项目货; 备着: 备着的 | null; 签自?: 签号 | null };
const 记号 = "shipment-shipped-before";
type 事务 = 包库型<"财务">;

/** 写项目之前读 */
export async function 读发前(tx: 事务, projectId: string): Promise<{ 原: 项目货; 备着: 备着的 | null }> {
  const 原 = await 看全部(() => 事务里读("财务", "项目", tx).project.findUniqueOrThrow({ where: { id: projectId }, select: { logisticsStatus: true, trackingNo: true } }));
  const 记 = await 读备着的货(tx, projectId);
  return { 原, 备着: 记 && { 货: 记.货, 单: 记.单 } };
}

/** 写项目上的物流状态、单号，同时记下原值 */
export async function 写并记发前(tx: 事务, me: { id: string; name: string }, projectId: string, x: Omit<发前, "写" | "签自">, 写: 项目货) {
  const 别发 = await 看全部(() => tx.entShipment.findMany({ where: { projectId, id: { not: x.单号 }, shippedAt: { not: null } }, select: { shippedAt: true } }));
  const 签自 = await 谁写的(tx, projectId, x.原.logisticsStatus, 别发.map((d) => d.shippedAt!.getTime()));
  await 写项目货(tx, projectId, 写);
  await 记操作("财务", tx, { userId: me.id, userName: me.name, action: 记号, entity: "Project", entityId: projectId, summary: "记下点「已发货」之前的物流状态", detail: JSON.stringify({ ...x, 写, 签自 }) });
}

export async function 发前们(tx: 事务, projectId: string): Promise<发前[]> {
  const 行 = await 看全部(() => 查操作("财务", tx, { where: { action: 记号, entity: "Project", entityId: projectId }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { detail: true } }));
  return 行.map((x) => JSON.parse(x.detail!) as 发前);
}

export const 货同 = (a: 项目货, b: 项目货) => a.logisticsStatus === b.logisticsStatus && a.trackingNo === b.trackingNo;

/**
 * 这一批该还原成什么：它记下的「原」如果是另一批写的、而那一次发货已经不作数（撤回 / 取消了），顺着往回找。
 * 在发 = 现在还算数的发货（单号 → 发货时刻毫秒）。两批可能写下一样的值：最近写它的那次还算数就停在这里。
 * 签.还对 = 别批里有签收的、没有还在路上的，「已签收」还说得通。说不通时（T-1879）：是哪次签收写的就退到那次之前；
 * 是人手选的照原值还原；没记录、又有货在路上的回 null 不动；没记录、没货在路上的照原值还原但请人核对。
 * 用了 = 照哪次签收记录退的，写完要记成用过
 */
export function 追原(这: 发前, 全: readonly 发前[], 在发: ReadonlyMap<string, number>, 签: { 们: readonly 签前[]; 还对: boolean; 路上: boolean; 名们: readonly string[] }): { 货: 项目货; 没记: boolean; 用了: 签前[] } | null {
  let 原 = 这.原, 于 = 这.发于, 签自 = 这.签自;
  const 用了: 签前[] = [];
  for (;;) {
    const 前 = 全.filter((r) => r.发于 < 于 && 货同(r.写, 原)).sort((a, b) => b.发于 - a.发于)[0];
    if (前 && 在发.get(前.单号) !== 前.发于) { 原 = 前.原; 于 = 前.发于; 签自 = 前.签自; continue; }
    if (签.还对 || !原.logisticsStatus || !签.名们.includes(原.logisticsStatus)) return { 货: 原, 没记: false, 用了 };
    const 自 = 签自;
    const 次 = 自 === null ? undefined : 自 ? 签.们.find((r) => 同签(r, 自)) : 签.们.filter((r) => r.签于 < 于 && r.写 === 原.logisticsStatus).sort((a, b) => b.签于 - a.签于)[0];
    if (!次) return 签.路上 ? null : { 货: 原, 没记: 自 !== null, 用了 };
    用了.push(次);
    原 = { ...原, logisticsStatus: 次.原 };
    于 = 次.签于;
    签自 = undefined;
  }
}
