/** 哪些表挂在客户 / 商机 / 合同上（team-scope.ts 判「同事的客户下面能不能新建」用） */
export const 范围父表: Record<string, Record<string, string>> = {
  CustomerPool: { customerId: "Customer" }, CustomerClaim: { customerId: "Customer" }, CustomerExtra: { customerId: "Customer" },
  CustomerMerge: { fromId: "Customer" }, CustomerNotDupe: { customerId: "Customer" },
  Contact: { customerId: "Customer" }, Lead: { customerId: "Customer" },
  Opportunity: { customerId: "Customer" }, OpportunityClose: { opportunityId: "Opportunity" }, OpportunityMoney: { opportunityId: "Opportunity" },
  Contract: { customerId: "Customer" }, ContractOwner: { contractId: "Contract" }, ContractMoney: { contractId: "Contract" },
  ContractWin: { opportunityId: "Opportunity", contractId: "Contract" },
  FollowUp: { customerId: "Customer", opportunityId: "Opportunity", contactId: "Contact" }, FollowUpSource: { followUpId: "FollowUp" },
  Task: { customerId: "Customer" }, FollowPlan: { customerId: "Customer" },
  Quote: { opportunityId: "Opportunity" }, QuoteLine: { quoteId: "Quote" },
  Attachment: { opportunityId: "Opportunity" },
};

/** 只读客户下面仍可新建的几种：跟进、它的来源、操作日志。计划、待办不在里面：建了以后本人也改不了、勾不掉 */
export const 互看可加 = new Set(["FollowUp", "FollowUpSource", "AuditLog"]);
