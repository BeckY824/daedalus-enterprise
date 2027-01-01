/** 项目页、结算卡用的平台单只读取数（T-1056，从 platform-db 拆出）。服务端专用 */
import { 包库 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 读组织 } from "@/lib/enterprise/org";
import { 是系统管理员, type 谁 } from "@/lib/enterprise/permissions";
import { 能办 } from "@/lib/enterprise/finance-people";
import { 字段权限of } from "@/lib/enterprise/field-perm";
import { 看得到金额 } from "@/packs/finance/lib/fee-values";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 分, 元, 应收of } from "@/packs/finance/lib/board/money";
import type { 结算预填 } from "@/packs/finance/lib/settle-view";
import { 找项目, 是本单负责人 } from "@/packs/finance/lib/board/platform-db";

const prisma = 包库("财务");

export type 平台页 = {
  平台单: boolean;
  金额: { amount: number; currency: string } | null;
  /** 在哪一批只说结清没有；整批到账不给 */
  批: { 结清: boolean; 批次id?: string } | null;
  能标: boolean; 能填: boolean; 能取消: boolean;
};

/** 项目页用。能看这一单合同金额的人看单笔；财务、系统管理员另带批次编号。别人 = null */
export async function 读平台单(me: 谁, projectId: string): Promise<平台页 | null> {
  if (!财务板块开着()) return null;
  const org = await 读组织();
  const p = await 找项目(prisma, projectId);
  if (!p) return null;
  const 财 = 能办("财务", me, org), 系管 = !!org && 是系统管理员(me, org), 全 = 财 || 系管, 本人 = 是本单负责人(me, p, org);
  if (!全 && ((await 字段权限of(me.id))("商机金额") === "藏" || !(await 看得到金额(me, org, p.id)))) return null;
  const [f, it] = await Promise.all([
    看全部(() => prisma.entProjectFinance.findUnique({ where: { projectId: p.id }, select: { platformOrder: true, orderAmount: true, orderCurrency: true } })),
    看全部(() => prisma.entPlatformSettleItem.findFirst({ where: { projectId: p.id, settle: { status: { not: "已作废" } } }, select: { settleId: true, settle: { select: { status: true } } } })),
  ]);
  const 是 = !!f?.platformOrder;
  return {
    平台单: 是,
    金额: f?.orderAmount != null && f.orderCurrency ? { amount: f.orderAmount, currency: f.orderCurrency } : null,
    批: it ? { 结清: it.settle.status === "已结清", ...(全 ? { 批次id: it.settleId } : {}) } : null,
    能标: 本人 && !是, 能填: 本人 && 是 && !it, 能取消: 全 && 是 && !it,
  };
}

/** 结算卡预填（T-1162）：订单金额减这一单的退货（和应收同一算法：财务没确认的退货不减，另带出来提一句）。
 * 只给默认值、不写库；财务板块关着、非平台单、订单金额空 = null。没进批次 = 没有退货。调用方先判过能填结算 */
export async function 读平台单结算预填(projectId: string): Promise<结算预填 | null> {
  if (!财务板块开着()) return null;
  const [f, it] = await Promise.all([
    看全部(() => prisma.entProjectFinance.findUnique({ where: { projectId }, select: { platformOrder: true, orderAmount: true, orderCurrency: true } })),
    看全部(() => prisma.entPlatformSettleItem.findFirst({ where: { projectId, settle: { status: { not: "已作废" } } }, select: { returnAmount: true, returnConfirmedAt: true } })),
  ]);
  if (!f?.platformOrder || f.orderAmount == null || !f.orderCurrency) return null;
  const 退 = it?.returnAmount ?? 0, 减 = it?.returnConfirmedAt ? 退 : 0;
  const { 行们 } = 应收of({ 平台单: { 订单分: 分(f.orderAmount), 币种: f.orderCurrency, 减去分: 分(减) } });
  return { 金额: 元(行们![0].分), 币种: f.orderCurrency, 订单金额: f.orderAmount, 退货: 减, 待确认退货: it?.returnConfirmedAt ? 0 : 退 };
}
