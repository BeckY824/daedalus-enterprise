/**
 * 赢单日汇率补上之后，把「已确认结算、因为缺汇率没固定」的提成当场固定（T-0698）。录、重取、自动补取三条路都调这里（order-fx-db.ts）。
 * 固定不固定只看 固定实际提成 那一道门：已固定的不动，没确认、异常、线下结清、没底价的照旧不固定。每固定一次留一条操作记录（同事务）
 */
import { 记操作 } from "@/lib/pack-write/notice";
import { 金额 } from "@/lib/currency"; import { 事务里读 } from "@/lib/pack-read";
import { 看全部, 结算写 } from "@/lib/team-scope";
import { 固定实际提成 } from "@/packs/finance/lib/commission-db";
import { 回款汇率开着 } from "@/lib/project-core/payment-fx-switch";
import { 结算状态值 } from "@/lib/project/order-amount";
import { 补固定动作, 补汇率固定头 } from "@/lib/project-core/settle-words";
import type { 包库型 } from "@/lib/pack-db";

export async function 汇率补上补固定(tx: 包库型<"财务">, 谁: { id: string; name?: string | null } | null, projectId: string, 现在: Date): Promise<boolean> {
  if (!回款汇率开着()) return false;
  return 结算写(() => 看全部(async () => {
    const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: projectId }, select: { name: true, phase: true, deletedAt: true, settleStatus: true, ownerId: true } });
    if (!p || p.deletedAt || p.phase !== "订单" || p.settleStatus !== 结算状态值.已确认) return false;
    if (!(await 固定实际提成(tx, projectId, 现在))) return false;
    const c = await tx.entCommission.findUniqueOrThrow({ where: { projectId }, select: { fixedAt: true, fixedDeal: true, fixedTotal: true, fixedMode: true, fixedCurrency: true, basePriceCurrency: true } });
    const 币 = (c.fixedMode ? c.fixedCurrency : c.basePriceCurrency) ?? undefined;
    await 记操作("财务", tx, {
        userId: 谁?.id ?? "", userName: 谁?.name || "系统", action: 补固定动作, entity: "Project", entityId: projectId, at: 现在,
        summary: `${补汇率固定头}项目「${p.name}」的提成已固定：${金额(c.fixedTotal ?? 0, 币)}`,
        detail: JSON.stringify({ 负责人: p.ownerId, 成交金额: c.fixedDeal, 合计: c.fixedTotal, 币种: 币 ?? null }),
      });
    return true;
  }));
}
