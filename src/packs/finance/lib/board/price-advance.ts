/**
 * 推进节点时按现有合计再比一次参考底价（T-1056）：离开「方案敲定」、完成「签订合同」。先录低价合同、后填参考底价的单在这里拦。
 * 没填参考底价的、订单填 0 的不比。平台单一样：填过参考底价的照样比，不管谁标的（不然先被拦再标一下就过去了）。
 * 平台单填了订单金额就一定拿它比，合同金额也填过的两个都比，任一低就拦（不然合同金额随手填个不低的数就绕过了）。
 */
import { 看全部 } from "@/lib/team-scope"; import { 事务里读 } from "@/lib/pack-read";
import { 是往前推, 结局叫法, type 阶段字典 } from "@/lib/project-core/nodes";
import { 企业版字典, 同名们 } from "@/lib/project-core/stage-dict";
import { 合计合同 } from "@/lib/project-core/contracts";
import { 合同格列 } from "@/lib/project/order-amount";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 查低价, 单笔 } from "@/packs/finance/lib/board/price-db";
import { 平台单照比话 } from "@/lib/project/finance-board/price-words";
import type { 包库型 } from "@/lib/pack-db";

type 位 = { phase: string; node: string };

/**
 * 点结局的同时节点往前挪（只有直接调接口、或页面开着时别人把进程退回了才会这样送）：带结局不算往前推，必填和比价都不查，
 * 改回进行中时又已经站在那一格，两道拦就都绕过了。板块开着时整笔不收
 */
export function 结局带往前话(p: 位, 到: 位 & { result?: string | null }, 字典: 阶段字典): string | null {
  if (!财务板块开着() || !到.result || !是往前推(到, p, 字典)) return null;
  return `「${结局叫法(到.result, 字典)}」只能停在现在这一步点，不能同时往前推进程；刷新看看现在在哪一步`;
}

export async function 推进低价话(tx: 包库型<"财务">, p: 位 & { id: string }, 到: 位): Promise<string | null> {
  if (!财务板块开着() || !是往前推(到, p, 企业版字典)) return null;
  if (!同名们("方案敲定").includes(p.node) && !同名们("签订合同").includes(p.node)) return null;
  return 看全部(async () => {
    const f = await tx.entProjectFinance.findUnique({ where: { projectId: p.id }, select: { platformOrder: true, orderAmount: true, orderCurrency: true, orderConfirmAt: true } });
    const 行 = await 事务里读("财务", "金额", tx).entProjectContract.findMany({ where: { projectId: p.id } });
    const 项 = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: p.id }, select: { ...合同格列, currency: true } });
    if (!项) return null;
    const 合 = 合计合同(行, 项);
    // 平台单：标记会清掉订单确认，金额那一格还在（确认过的订单额或平台订单金额），一样拿来比
    const 比合同 = !!合.生效份数 && (合.来源 === "合同表" || (合.数 ?? 0) > 0);
    const 比订单 = !!(f?.platformOrder || (f?.orderConfirmAt && !比合同)) && (f.orderAmount ?? 0) > 0;
    const 低 = (比订单 ? await 查低价(tx, p.id, 单笔(f!.orderAmount, f!.orderCurrency ?? 项.currency)) : null)
      ?? (比合同 ? await 查低价(tx, p.id, 合.分币种) : null);
    return 低 && f?.platformOrder ? `${低}${平台单照比话}` : 低;
  });
}
