/** 每个包声明自己要碰哪些表（解耦，T-1704 丁）：没声明的，经 lib/pack-db.ts 拿到的库在类型上就没有。只管类型，运行时不读它 */
import type { Prisma } from "@/generated/prisma";

type 表名 = Uncapitalize<Prisma.ModelName>;
/** 自己的：这个包独有；只看：只给读的方法；也写：别处的表，但要写 */
type 声明 = { readonly 自己的: readonly 表名[]; readonly 只看: readonly 表名[]; readonly 也写: readonly 表名[] };

export const 包表 = {
  渠道: {
    自己的: ["channel", "entChannelMain", "entChannelInvest", "entChannelVisit", "entChannelTenure", "entChannelCreditOk"],
    只看: ["customer", "customerOwnerLog", "entPoolInvalidLog", "project", "projectNodeLog", "user", "entTenure", "entLeadVerify", "entReasonClass"],
    也写: [],
  },
  教练: {
    自己的: ["entCoachTopic", "entCoachReply", "entCoachNod", "entCoachEdit", "entSkillScore", "entRecordingStar", "entRecordingStarVote", "entScript", "entScriptScene", "entCoachRecording", "entPlaybook", "entPlaybookVersion", "entPlaybookScore"],
    只看: ["attachment", "customer", "entBlocker", "followUp", "project", "projectNodeLog", "user"],
    也写: [],
  },
  看板: {
    自己的: [],
    只看: [
      "attachment", "contact", "contactMethod", "contract", "customer", "entBlocker", "entBlockerReason", "entBlockerReasonLink",
      "followPlan", "followUp", "followUpProject", "project", "projectContact", "projectCustomer", "projectNodeLog", "task", "user",
    ],
    也写: [],
  },
  飞书: {
    自己的: ["inboundCommunicationIngest"],
    只看: ["auditLog", "customer", "entFollowUpMeta", "entProjectNote", "followPlan", "followUpProject", "project"],
    也写: ["attachment", "entNotice", "followUp", "user"],
  },
  财务: {
    自己的: [
      "entCommission", "entCommissionSplit", "entContractChange", "entCustomFeeField", "entCustomerBilling", "entInvoiceRequest", "entPaymentAlloc",
      "entPaymentStage", "entPlatformReceipt", "entPlatformSettle", "entPlatformSettleItem", "entPriceLog", "entProjectFeeValue",
      "entProjectFinance", "entProjectFx", "entProjectInvoice", "entProjectPayment", "entRefund", "entShipment",
    ],
    只看: ["customer", "entDept", "entDictItem", "entLegacyTransfer", "entMember", "entRequiredBlock", "projectMember", "projectNodeLog", "user"],
    也写: ["attachment", "auditLog", "entImportBatch", "entImportRow", "entNotice", "entProjectContract", "project", "setting"],
  },
} as const satisfies Record<string, 声明>;
