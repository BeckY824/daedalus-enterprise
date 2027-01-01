/** 首款 / 结清两道拦、节点必填要的财务数据（T-1056）。总开关关着第一行就返回，新表一行不读 */
import type { 包库型 } from "@/lib/pack-db"; import { 事务里读 } from "@/lib/pack-read";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 换合同合计 } from "@/lib/project/contracts-db";
import { 订单展示金额含来源, 订单金额列of } from "@/lib/project/order-amount";
import { 结算开着 } from "@/lib/project-core/settle-switch";
import { 方案敲定老单 } from "@/packs/finance/lib/board/order-age-db";
import { 底价情况, 免参考底价 } from "@/packs/finance/lib/board/price-relief";
import { type 财务必填数据 } from "@/lib/project/finance-board/required-slots";
import { 外贸项目 } from "@/lib/project/foreign-line";

export type 免查读库 = Pick<包库型<"财务">, "entProjectFinance" | "entPaymentStage" | "project" | "entProjectContract" | "entShipment" | "projectNodeLog" | "setting" | "entMember" | "entDictItem">;

/** 关着 = {}（展开后和原来一样）。没有那一行、没有付款阶段都当「没有」，不放过 */
export async function 读财务必填(tx: 免查读库, projectId: string): Promise<{ 财务?: 财务必填数据 }> {
  if (!财务板块开着()) return {};
  const [财务, 段们, 发货单] = await Promise.all([
    tx.entProjectFinance.findUnique({ where: { projectId }, select: { platformOrder: true, orderAmount: true, noDeposit: true, invoiceWish: true, actualSettledAt: true, suggestedPrice: true, orderConfirmAt: true } }),
    tx.entPaymentStage.findMany({ where: { projectId, voidedAt: null } }),
    // 最近一张没取消的发货单：自提的免物流单号
    tx.entShipment.findFirst({ where: { projectId, status: { not: "已取消" } }, orderBy: { seq: "desc" }, select: { method: true } }),
  ]);
  // 全款只拿来核各段加起来够不够：没有付款阶段就不读
  const 全款 = 段们.length ? await 读全款(tx, projectId) : null;
  const 有建议价 = 财务?.suggestedPrice != null;
  const 外贸 = await 外贸项目(tx, projectId);
  // 打开前就停在方案敲定的单：没填建议成交价不拦，项目页另出提醒
  // 历史项目和标品根本不要参考底价（T-1683），不算「只提醒」：照常自动推
  const 情 = 有建议价 ? null : await 底价情况(projectId, tx);
  const 免价 = !!情 && 免参考底价(情);
  const 只提醒 = !有建议价 && !免价 && await 方案敲定老单(projectId, tx);
  return { 财务: { 财务, 段们, 全款, 外贸, 有建议价, ...(只提醒 ? { 建议价只提醒: true } : {}), ...(免价 ? { 建议价免: true } : {}), 订单确认: !!财务?.orderConfirmAt, 自提: 发货单?.method === "自提" } };
}

/** 这一单按订单该收多少（lib/project/order-amount.ts 的口径：结算已确认认结算金额，否则合同金额，多份合同取合计）。只有预计金额、或合同有多个币种 = 不知道 */
async function 读全款(tx: 免查读库, projectId: string): Promise<{ 数: number; 币种: string } | null> {
  const 结算开 = 结算开着();
  const 行 = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: projectId }, select: { id: true, ...订单金额列of(结算开) } });
  if (!行) return null;
  const [带] = await 换合同合计([行], tx);
  const { 数, 币种, 来源 } = 订单展示金额含来源({ ...带, phase: "订单" }, 结算开);
  if (来源 === "预计" || (来源 === "合同" && 带.别币?.length)) return null;
  return { 数, 币种 };
}
