import type { 包库型 } from "@/lib/pack-db";
import type { Prisma } from "@/generated/prisma";

/** 项目上有没有财务板块的记录（T-1056）：项目合并、导入撤回都按它拦，不看开关（录过就是录过）。新加挂项目的财务表要补进来 */
/** 节点走进生产备货时系统自动建的发货单（shipment-enter.ts）：没人动过的不算财务记录 */
export const 有财务记录的自动建单人 = "系统:进生产备货";
/** 导入历史项目标的「历史补录」放行（project-target.ts）：这一行别的什么都没填过的不算财务记录，整批撤回照删 */
export const 导入补录人 = "系统:导入历史补录";

export const 有财务记录 = {
  OR: [
    { entFinance: { is: { OR: [{ preShippedById: null }, { preShippedById: { not: 导入补录人 } }, { platformOrder: true }, { noDeposit: true }, { actualSettledAt: { not: null } }, { orderConfirmAt: { not: null } }, { orderAmount: { not: null } }, { suggestedPrice: { not: null } }, { salesOrderNo: { not: null } }, { expectedShipAt: { not: null } }, { cancelStatus: { not: null } }, { invoiceWish: { not: "还没定" } }] } } }, { entPriceLogs: { some: {} } }, { entContractChanges: { some: {} } }, { entPaymentStages: { some: {} } },
    { entRefunds: { some: {} } }, { entInvoiceRequests: { some: {} } }, { entPlatformItems: { some: {} } }, { entShipments: { some: { OR: [{ createdById: null }, { createdById: { not: 有财务记录的自动建单人 } }, { requestedAt: { not: null } }, { readyAt: { not: null } }] } } },
  ],
} satisfies Prisma.ProjectWhereInput;

/** 导入的历史项目已经过了「生产备货」：记一行「历史补录」放行 */
export const 记历史补录放行 = (tx: Pick<包库型<"财务">, "entProjectFinance">, projectId: string, 现在: string) =>
  tx.entProjectFinance.create({ data: { projectId, preShipped: true, preShippedById: 导入补录人, preShippedAt: new Date(现在) } });
