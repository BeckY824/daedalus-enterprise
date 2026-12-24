import type { Prisma } from "@/generated/prisma";

/** 项目上有没有财务板块的记录（T-1056）：项目合并、导入撤回都按它拦，不看开关（录过就是录过）。新加挂项目的财务表要补进来 */
export const 有财务记录 = {
  OR: [
    { entFinance: { isNot: null } }, { entPriceLogs: { some: {} } }, { entContractChanges: { some: {} } }, { entPaymentStages: { some: {} } },
    { entRefunds: { some: {} } }, { entInvoiceRequests: { some: {} } }, { entPlatformItems: { some: {} } }, { entShipments: { some: {} } },
  ],
} satisfies Prisma.ProjectWhereInput;
