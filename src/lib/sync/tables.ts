/**
 * 团队同步（2026-10-03，0.46.15 第 5 块）：哪些表同步、哪些列不同步、哪些列指向人。
 * 设计依据：~/CRM/团队同步探针-2026-10-03.md。
 *
 * 这三份清单都**必须和 prisma/schema.prisma 对得上**——加了表、加了指向人的列，这里不改不会报错，
 * 只会让那份数据悄悄不同步、或者改身份时漏改一列。tests/sync-tables.test.ts 对着 schema 一条条钉着。
 */

/**
 * 要同步的表。顺序 = 建表依赖顺序（被指的在前）：第一次推全量时按这个顺序记，别人回放时外键不打架。
 * 不同步的：AI 对话三张（AiConversation / AiMessage / AiProject，本来就只有自己看得见）、
 * 导入批次两张（ImportBatch / ImportRow，是本机的撤销记录）、WorkspaceAccount（托管版用的）。
 */
export const 同步表 = [
  "User",
  "Setting",
  "Channel",
  "Customer",
  "CustomerPool",
  "CustomerClaim",
  "CustomerExtra",
  // 合并重复（2026-10-20）：合并记号、「不是同一个人」。都不建外键，排在客户后面就行
  "CustomerMerge",
  "CustomerNotDupe",
  "Contact",
  "UnassignedContact",
  "Lead",
  "Opportunity",
  "OpportunityClose",
  "OpportunityMoney",
  "Contract",
  "ContractOwner",
  "ContractMoney",
  "ContractWin",
  "FollowUp",
  "FollowUpSource",
  "Task",
  "FollowPlan",
  "AuditLog",
  "Quote",
  "QuoteLine",
  // 外贸订单 / 供应商整套（TradeOrder、Supplier 等 7 张）2026-10-29 连表删了（迁移 066）
  // 商机的产品图片（2026-10-22 D-24）：同步的只是这一行（名字、大小、sha256），文件走单独的密文通道（sync/attach-client.ts）
  "Attachment",
] as const;

/** 明确不同步的表（和上面合起来要覆盖 schema 里的全部模型，守卫用例据此判「新加的表没人管」） */
export const 不同步表 = [
  // 公海认领评级（T-1176）：企业版一台服务器，算出来的和领取时的留底都不同步
  "CustomerPoolRating", "CustomerPoolRatingClaim",
  // AI 建议卡只落一次的记号（T-1361）：企业版一台服务器
  "EntAiCardOnce",
  // 麦麦出卡留底（T-1672）：企业版一台服务器
  "EntAiCardTrace",
  // 成员在职分段（T-1477）：企业版一台服务器
  "EntTenure",
  "AiConversation", "AiMessage", "AiProject", "ImportBatch", "ImportRow", "WorkspaceAccount",
  // 客户编号计数（11-17 客户抬头 PR-1，迁移 147）：企业版一台服务器上发号，不走团队同步
  "CustomerNoSeq",
  // 每个人的界面偏好（T-0289）：企业版一台服务器，别的版本照旧存本机
  "UserPref",
  // 客户星标（T-0553）：个人偏好，原来的收藏（Setting）也不同步
  "CustomerStar",
  // 团队版项目模式 1a（2026-10-23）先只在本机；1b 接同步时挪进 同步表，路由按 Project.ownerId + customerId
  "Project", "ProjectMember", "ProjectRole", "ProjectExceptionCategory", "ProjectNodeLog", "FollowUpProject", "CustomerCreator",
  // 客户换负责人的记录（2026-10-24 企业版 D-36）：同项目模式一起先只在本机
  "CustomerOwnerLog",
  // 企业版数据接入（2026-10-24）：企业版私有部署一台服务器，导入记录、对照、冲突都只在这台
  "EntImportBatch", "EntImportRow", "EntExternalRef", "EntConflict", "EntTrash", "EntSnapshot",
  // 企业版组织架构（2026-10-24）：企业版是一台服务器上的网页，不走团队同步
  "EntDept", "EntMember",
  // 企业版线索分配（2026-10-24）：同上
  "EntLeadAssign", "EntLeadQuota",
  // 企业版沟通标记（2026-10-26）：同上
  "EntFollowUpMark",
  // 企业版提成（2026-10-26）：同上
  "EntCommission", "EntCommissionSplit",
  // 企业版「交接中」（2026-10-26）：同上
  "EntHandover",
  // 12-22 第 2 阶段转让异议（迁移 20261203210000-ent-transfer-objection）：同上
  "EntTransferObjection",
  // 企业版联系方式子表（2026-10-26，migrations/054）：同上
  "ContactMethod",
  // 企业版卡点、沟通记录编号（2026-10-26）：同上
  "EntBlocker", "EntBlockerLog", "EntFollowUpMeta",
  // 企业版卡点认领人、阻碍原因字典（2026-11-01）：同上
  "EntBlockerClaim", "EntBlockerReason", "EntBlockerReasonLink",
  // 企业版选项字典（2026-10-26，migrations/057）：同上
  "EntDictItem",
  // 企业版渠道投入（2026-10-29，migrations/071）：同上
  "EntChannelInvest",
  // 企业版线索有效性验证、配额加额（2026-10-29，migrations/088、089）：同上
  "EntLeadVerify", "EntLeadVerifyLog", "EntLeadQuotaBonus",
  // 企业版关联客户（2026-10-29，migrations/075）：同上
  "EntCustomerLink",
  // 企业版联系人挂多位客户（2026-10-29，migrations/090）：同上
  "ContactCustomer",
  // 企业版项目关联客户 / 联系人（2026-10-29 P17，migrations/094、095）：同上
  "ProjectCustomer",
  "ProjectContact",
  // 企业版项目回款（2026-10-31，migrations/100）：同上
  "EntProjectPayment",
  // 企业版站内通知（2026-11-01）：同上
  "EntNotice",
  // 企业版主渠道（2026-11-08，migrations/111）：同上
  "EntChannelMain",
  // 企业版撞号台账（2026-11-10，migrations/115）：同上
  "EntDupeHit",
  // 企业版扫库检测的查询记录与触发名单（2026-11-27，迁移 178）：同上
  "EntScanQuery", "EntScanTrigger",
  // 企业版客户终止凭证（2026-12-01，迁移 200）：同上
  "EntInvalidProof",
  // 企业版功能使用计数（2026-12-15，迁移 20261215010000）：同上
  "EntUseCount",
  // 企业版教练主题（2026-11-17，迁移 144）：企业版是一台服务器上的网页，不走团队同步
  "EntCoachTopic", "EntCoachReply",
  // 回复上的认可、改一句（T-0664，迁移 20261230110000）：同上
  "EntCoachNod", "EntCoachEdit",
  // 企业版录音点评的录音（2026-11-22，迁移 162）：同上
  "EntCoachRecording",
  // 批量操作记录的对象清单（1213A-B3，迁移 20261213200100）：只在企业版这台服务器上，跟着 AuditLog 的批量行走，不走团队同步
  "AuditLogTarget",
  // 话术库（2026-12-11，迁移 20261211120000）：企业版一台服务器上的网页，不走团队同步
  "EntScript", "EntScriptScene", "EntRecordingStar", "EntRecordingStarVote",
  // 打法（迁移 20261229120000）：企业版一台服务器上的网页，不走团队同步
  "EntPlaybook", "EntPlaybookVersion",
  // 能力打分存分（2026-12-13，迁移 20261213100000）：同上，企业版一台服务器上的网页
  "EntSkillScore",
  // 共享确认（1213A-H10，迁移 20261213230000）：同上，企业版一台服务器上的网页
  "EntShareConfirm",
  // 金额第二刀 A 单（迁移 20261215020000 起）：多份合同、发票、汇率缓存，同上，企业版一台服务器上的网页
  "EntProjectContract", "EntProjectInvoice", "EntFxRate", "EntProjectFx",
  // 可开票算法的自定义费用字段和每个项目的值（1217A-187，迁移 20261216010000）：同上
  "EntCustomFeeField", "EntProjectFeeValue",
  // 财务板块（T-1056，迁移 20261224100000 起）：同上，企业版一台服务器上的网页
  "EntProjectFinance", "EntPriceLog", "EntRefund", "EntContractChange", "EntPaymentStage", "EntPaymentAlloc", "EntInvoiceRequest", "EntCustomerBilling", "EntPlatformSettle", "EntPlatformSettleItem", "EntPlatformReceipt", "EntShipment",
  // 企业版客户三态：客户钟、状态留痕、冷项目（2026-11-11，migrations/121–123）：同上
  "EntCustomerClock", "EntCustomerStateLog", "EntProjectCold",
  // E-1021 起算往后挪小表（迁移 E-1021）：同上，企业版一台服务器上的写入脚本落的，不走团队同步
  "EntCustomerStartShift",
  // 企业版客户三态：沟通第一次有效的时刻（2026-11-12，migrations/132）：同上
  "EntFollowUpFirstValid",
  // 企业版有效沟通二期：24 小时内重复上一条的标记（2026-12-01，migrations/197）：同上
  "EntFollowUpDup",
  // 同上：不算有效沟通的标记（2026-12-01，migrations/198）
  "EntFollowUpInvalid",
  // E-843 / E-848 首条有效状态条固化记录（2026-12-04）：同上
  "EntFollowJudgeNote",
  // T-0532 凑字 / 敷衍的 AI 语义复核结论（迁移 20261217020000）：同上
  "EntFollowAiJudge",
  // 同上：4 个待定入口带出的沟通不打未计入标（2026-12-01，migrations/199）
  "EntFollowUpP2Pending",
  // 企业版超时未跟进自动转（2026-11-17，migrations/150）：同上
  "EntReplyOverdue",
  // 企业版判无效待补（2026-11-20，migrations/155）：同上
  "EntLeadMakeup",
  // 企业版主动放弃（豁免）（2026-11-20，migrations/160）：同上
  "EntLeadGiveUp",
  // 企业版必填拦截记录（2026-11-23，migrations/164）：同上
  "EntRequiredBlock",
  // 企业版合并客户的合并单（2026-11-25，迁移 171）：同上；挪动明细只对这台库里的行 id 有意义，撤回也只在这台做
  "EntCustomerMerge",
  // 企业版跨负责人合并申请和同意人（2026-11-26，迁移 174）：同上；申请执行时调的是这台库里的合并，也只在这台做
  "EntMergeRequest", "EntMergeApprover",
  // 企业版单日放回上限的审批单（迁移 199）：同上；只在这台服务器上审批、放回
  "EntReleaseCap",
  // 历史留存划转申请（T-0219，迁移 20261222090100）：同上；只在这台服务器上审批
  "EntLegacyTransfer",
  // 手填原因的类别（T-1041，迁移 20261224100000）：同上；归类和确认只在这台服务器上做
  "EntReasonClass",
  // 首次跟进「没联系上」记录（T-1372，迁移 20261227100000）：同上；计时只在这台服务器上
  "EntNoReach",
  // 删除申请（T-1025，迁移 20261224110000）：同上；只在这台服务器上处理
  "EntDeleteRequest",
  // 分错业务线申请（T-0435，迁移 20261229100000）：同上；只在这台服务器上处理
  "EntLineFix",
  // 项目进程（T-0727）：随项目模式先只在本机
  "EntProjectNote",
  // 企业版客户背调（2026-11-12，migrations/183）：同上
  "EntCustomerResearch",
  // 跨负责人项目直接合并申请（2026-11-28，迁移 20261203210100-ent-project-merge-request）：同上
  "EntProjectMergeRequest",
  // E-850 重复咨询 v1（迁移 20261204130000）：同上
  "EntRepeatTodo", "EntRepeatCreateGate", "EntRepeatEntry",
  // 5.3 沟通无感录入入站采集表（迁移 20261205160000-inbound-communication-ingest）：企业版服务端入站流水，不走团队同步
  "InboundCommunicationIngest",
  // 企业版 AI 点数计费（P2-L1，迁移 20261205150001 等）：额度账、冻结、结算、退回、充值码都在企业版这一台服务器记账，不走团队同步
  "EntCreditAccount", "EntCreditGrant", "EntCreditHold", "EntCreditSettle", "EntCreditRefund", "EntCreditCode",
  // 二阶段 8.3 AI 落库频控放行流水（迁移 20261208100000-ent-ai-hit）：服务端本机流水，不走团队同步
  "EntAiHit",
  // 企业版按人停表（T-0423）：接收设置版本、请假、按天例外都在企业版这一台服务器上，不走团队同步
  "EntReceiveLeave", "EntReceiveDay", "EntReceiveVersion",
  // 企业版岗位接任（T-0565②，E-1456）：原岗位人 → 接任者的登记与快照，只在企业版这一台服务器上，不走团队同步
  "EntPostHandover",
] as const;

/**
 * 不同步的列：
 *   派生字段——收到别人的改动后本机重算（探针场景 ③：「最近跟进」按后写为准同步会拿到后补记的那条）。
 *   **归属三件套（attributionChannelId / attributionCustomerId / channelOwnerId）不算派生**：它们是保存那一刻
 *   按推荐链固化的（lib/attribution.ts：「后续改动上游不会追溯性地改变已有学员的归属」），和推荐人一起写、一起同步；
 *   User.password——每台各登各的云端账号，本机密码只是占位。
 *   User.role——老板 / 业务员按中转的成员名单每台自己对（lib/sync/client.ts 对齐角色、lib/team-scope.ts）：
 *   同步的话谁都能在自己电脑上把自己改成老板，再同步给全队（2026-10-04 两档权限）。别人的账号同步进来默认业务员
 */
export const 不同步列: Record<string, string[]> = {
  // customerNo：客户编号（11-17 PR-1）企业版服务器上发号、唯一索引，不随团队同步带到别的机器
  // assignLock：分配方式「人工锁定」标记（1213A-B3）企业版一台服务器上的重算依据，不随团队同步
  Customer: ["lastFollowAt", "customerNo", "assignLock"],
  User: ["password", "role"],
};

/** Setting 只同步这几个 key：业务配置是全团队一份；AI Key、本机偏好不同步 */
export const 同步的设置 = ["business"];

/**
 * 指向人（User.id）的列。改身份时一列不漏地改过去。
 * **有一半没有外键**（ContractOwner、AuditLog、Project…），光靠 PRAGMA foreign_key_list 找不全（探针场景 ①）。
 */
export const 指向人的列: [string, string][] = [
  ["UnassignedContact", "ownerId"],
  ["Lead", "ownerId"],
  ["Channel", "channelOwnerId"],
  // 渠道创建人（2026-10-29，migrations/070）：不建外键
  ["Channel", "createdById"],
  // 联系人谁建的（2026-11-12，migrations/135，只在受限客户详情新增时写）：不建外键
  ["Contact", "createdById"],
  // 移出的联系人带着原贡献人（迁移 182）：不建外键
  ["UnassignedContact", "createdById"],
  ["Customer", "salesOwnerId"],
  ["Customer", "channelOwnerId"],
  ["CustomerPool", "userId"],
  ["CustomerClaim", "userId"],
  ["CustomerMerge", "userId"],
  ["CustomerNotDupe", "userId"],
  ["CustomerNotDupe", "undoneById"],
  ["ContractOwner", "salesOwnerId"],
  ["ContractOwner", "channelOwnerId"],
  ["Opportunity", "ownerId"],
  ["FollowUp", "ownerId"],
  ["Task", "ownerId"],
  ["FollowPlan", "ownerId"],
  ["AuditLog", "userId"],
  ["AiConversation", "ownerId"],
  ["AiProject", "ownerId"],
  // 界面偏好（T-0289）：不建外键
  ["UserPref", "userId"],
  ["CustomerStar", "userId"],
  ["ImportBatch", "userId"],
  ["WorkspaceAccount", "userId"],
  ["Attachment", "userId"],
  // 回款凭证被财务退回的人（金额第二刀 E-1300②）：不建外键
  ["Attachment", "returnedById"],
  // 项目模式 1a（2026-10-23）：都不建外键，靠这里改身份
  ["Project", "ownerId"],
  ["Project", "creatorId"],
  ["Project", "balanceSettledById"],
  ["Project", "invoicedById"],
  // 财务管理·结算（1212A-67A）：填的人、确认的人，不建外键
  ["Project", "settleById"],
  ["Project", "settleConfirmedById"],
  ["Project", "commissionOfflineSettledById"],
  ["Project", "acceptancePassedById"],
  ["ProjectMember", "userId"],
  ["ProjectMember", "invitedById"],
  ["ProjectNodeLog", "userId"],
  ["EntBlocker", "assigneeId"],
  ["EntBlocker", "creatorId"],
  // 卡点认领人、原因是谁加的（2026-11-01）：不建外键
  ["EntBlockerClaim", "userId"],
  ["EntBlockerReason", "createdById"],
  ["EntBlockerLog", "userId"],
  ["EntBlockerLog", "fromUserId"],
  ["EntBlockerLog", "toUserId"],
  // 企业版站内通知（2026-11-01）：不建外键
  ["EntNotice", "userId"],
  // AI 建议卡只落一次库的记号（T-1361）：不建外键
  ["EntAiCardOnce", "userId"],
  // 麦麦出卡留底（T-1672）：不建外键
  ["EntAiCardTrace", "userId"],
  // 成员在职分段（T-1477）：谁的、谁改的；不建外键
  ["EntTenure", "userId"],
  ["EntTenure", "byUserId"],
  // 企业版撞号台账（2026-11-10）：查询人、命中负责人，不建外键
  ["EntDupeHit", "userId"],
  ["EntDupeHit", "ownerId"],
  ["EntDupeHit", "approverId"],
  ["EntDupeHit", "decidedById"],
  // 企业版 AI 点数计费（P2-L1）：冻结 / 结算 / 退回的调用人，不建外键
  ["EntCreditHold", "userId"],
  ["EntCreditSettle", "userId"],
  ["EntCreditRefund", "userId"],
  // 企业版扫库检测（2026-11-27，迁移 178）：查询人、被查的人、通知收件人，不建外键
  ["EntScanQuery", "userId"],
  ["EntScanTrigger", "userId"],
  ["EntScanTrigger", "notifiedTo"],
  // 企业版客户终止凭证（2026-12-01，迁移 200）：上传人，不建外键
  ["EntInvalidProof", "createdById"],
  // 企业版功能使用计数（2026-12-15）：用的人，不建外键
  ["EntUseCount", "userId"],
  // 企业版教练主题（2026-11-17，迁移 144）：发起人、关的人、回复人，不建外键
  // 企业版按人停表（T-0423）：请假 / 按天例外 / 设置版本的本人，不建外键
  ["EntReceiveLeave", "userId"],
  ["EntReceiveDay", "userId"],
  ["EntReceiveVersion", "userId"],
  // 企业版岗位接任（T-0565②）：原岗位人、接任者，不建外键
  ["EntPostHandover", "fromUserId"],
  ["EntPostHandover", "toUserId"],
  ["EntCoachTopic", "authorId"],
  ["EntCoachTopic", "closedById"],
  ["EntCoachReply", "userId"],
  // 认可、改句的人（T-0664），不建外键
  ["EntCoachNod", "userId"],
  ["EntCoachEdit", "userId"],
  // 企业版录音点评（2026-11-22，迁移 162）：录的人，不建外键
  ["EntCoachRecording", "authorId"],
  // 话术库（2026-12-11）：创建人，不建外键
  ["EntScript", "createdById"],
  ["EntScriptScene", "createdById"],
  // 打法：作者、改稿人、审的人，不建外键。editorIds 是 JSON 快照（改过这一版的人），不随改指走
  ["EntPlaybook", "authorId"],
  ["EntPlaybookVersion", "editorId"],
  // 录音加精（2026-12-11）：提名人、确认人、投票人，不建外键
  ["EntRecordingStar", "nominatorId"],
  ["EntRecordingStar", "decidedById"],
  ["EntRecordingStarVote", "userId"],
  // 能力打分（2026-12-13）：被评人、打分人，不建外键
  ["EntSkillScore", "subjectId"],
  ["EntSkillScore", "raterId"],
  // 金额第二刀 A 单：建合同 / 作废合同 / 建发票的人，回款与发票的财务确认人，不建外键
  ["EntProjectContract", "createdById"],
  ["EntProjectContract", "voidedById"],
  ["EntProjectInvoice", "createdById"],
  ["EntProjectInvoice", "confirmedById"],
  ["EntProjectInvoice", "voidedById"],
  ["EntProjectPayment", "confirmedById"],
  ["EntProjectFx", "confirmedById"],
  ["EntProjectFeeValue", "updatedById"],
  // 财务板块（T-1056）：录、审、确认、放行、安排的人，都不建外键
  ["EntProjectFinance", "priceById"],
  ["EntProjectFinance", "platformById"],
  ["EntProjectFinance", "invoiceWishById"],
  ["EntProjectFinance", "orderConfirmById"],
  ["EntProjectFinance", "actualSettledById"],
  ["EntProjectFinance", "preShippedById"],
  ["EntProjectFinance", "preShippedBackById"],
  ["EntProjectFinance", "cancelById"],
  ["EntPriceLog", "byUserId"],
  ["EntRefund", "byUserId"],
  ["EntRefund", "confirmedById"],
  ["EntContractChange", "byUserId"],
  ["EntContractChange", "reviewedById"],
  ["EntContractChange", "effectiveById"],
  ["EntContractChange", "withdrawnById"],
  ["EntPaymentStage", "createdById"],
  ["EntPaymentStage", "updatedById"],
  ["EntPaymentAlloc", "updatedById"],
  ["EntInvoiceRequest", "byUserId"],
  ["EntInvoiceRequest", "handledById"],
  ["EntCustomerBilling", "createdById"],
  ["EntPlatformSettle", "createdById"],
  ["EntPlatformSettle", "settledById"],
  ["EntPlatformSettle", "voidedById"],
  ["EntPlatformSettle", "discountConfirmedById"],
  ["EntPlatformSettleItem", "returnById"],
  ["EntPlatformSettleItem", "returnConfirmedById"],
  ["EntPlatformReceipt", "createdById"],
  ["EntPlatformReceipt", "confirmedById"],
  ["EntPlatformReceipt", "voidedById"],
  ["EntShipment", "readyById"],
  ["EntShipment", "requestedById"],
  ["EntShipment", "verdictById"],
  ["EntShipment", "chasedById"],
  ["EntShipment", "adminAskedById"],
  ["EntShipment", "adminDoneById"],
  ["EntShipment", "arrangedById"],
  ["EntShipment", "withdrawnById"],
  ["EntShipment", "shippedById"],
  ["EntShipment", "signedById"],
  ["EntShipment", "returnedById"],
  ["EntShipment", "cancelledById"],
  ["EntShipment", "createdById"],
  ["EntShareConfirm", "creatorId"],
  ["EntShareConfirm", "decidedById"],
  // 企业版客户三态状态留痕（2026-11-11）：谁改的；撤销转让 / 待交接那几行的从谁、到谁（迁移 128 / 129）。都不建外键
  ["EntCustomerStateLog", "userId"],
  ["EntCustomerStateLog", "fromOwnerId"],
  ["EntCustomerStateLog", "toOwnerId"],
  // 企业版渠道投入是谁录的（2026-10-29）
  ["EntChannelInvest", "userId"],
  // 主渠道负责人（2026-11-10，migrations/118）：不建外键
  ["EntChannelMain", "ownerId"],
  // 企业版关联客户是谁关联的（2026-10-29）：不建外键
  ["EntCustomerLink", "userId"],
  ["ProjectNodeLog", "fromOwnerId"],
  ["ProjectNodeLog", "toOwnerId"],
  ["CustomerCreator", "userId"],
  ["CustomerOwnerLog", "userId"],
  ["CustomerOwnerLog", "fromOwnerId"],
  ["CustomerOwnerLog", "toOwnerId"],
  // 公海认领评级领取时的留底（T-1176）：表不同步，改身份要改到
  ["CustomerPoolRatingClaim", "toUserId"],
  ["CustomerPoolRatingClaim", "byUserId"],
  // 企业版数据接入（2026-10-24）
  ["EntImportBatch", "userId"],
  ["EntConflict", "resolvedById"],
  ["EntSnapshot", "userId"],
  // 企业版组织架构（2026-10-24）：不建外键
  ["EntMember", "userId"],
  ["EntMember", "managerId"],
  ["EntMember", "dottedManagerId"],
  // 企业版线索分配（2026-10-24）：不建外键
  ["EntLeadAssign", "toUserId"],
  ["EntLeadAssign", "fromUserId"],
  ["EntLeadAssign", "byUserId"],
  ["EntLeadQuota", "userId"],
  ["EntLeadQuota", "setById"],
  // 企业版提成（2026-10-26）：不建外键
  ["EntCommission", "updatedById"],
  ["EntCommission", "fixedOwnerId"],
  ["EntCommissionSplit", "userId"],
  ["EntCommissionSplit", "setById"],
  // 企业版「交接中」（2026-10-26）：不建外键
  ["EntHandover", "fromUserId"],
  ["EntHandover", "toUserId"],
  ["EntHandover", "byUserId"],
  ["EntHandover", "doneById"],
  // 12-22 转让异议（迁移 20261203210000-ent-transfer-objection）：不建外键
  ["EntTransferObjection", "objectorUserId"],
  ["EntTransferObjection", "operatorUserId"],
  ["EntTransferObjection", "toOwnerId"],
  ["EntTransferObjection", "judgedById"],
  // 企业版线索有效性验证、配额加额（2026-10-29）：不建外键
  ["EntLeadVerify", "verifiedById"],
  ["EntLeadVerify", "reviewedById"],
  ["EntLeadVerify", "finalById"],
  ["EntLeadVerifyLog", "userId"],
  ["EntLeadQuotaBonus", "userId"],
  // 企业版判无效待补（2026-11-20）：不建外键
  ["EntLeadMakeup", "userId"],
  // 企业版主动放弃（豁免）（2026-11-20）：不建外键
  ["EntLeadGiveUp", "userId"],
  ["EntLeadGiveUp", "toUserId"],
  // 企业版必填拦截记录（2026-11-23）：不建外键
  ["EntRequiredBlock", "userId"],
  // 企业版项目回款（2026-10-31）：谁记的
  ["EntProjectPayment", "userId"],
  // 企业版合并客户的合并单（2026-11-25）：谁并的、被并客户当时的负责人和创建人、谁撤回的；不建外键
  ["EntCustomerMerge", "byUserId"],
  ["EntCustomerMerge", "fromOwnerId"],
  ["EntCustomerMerge", "fromCreatorId"],
  ["EntCustomerMerge", "undoneById"],
  // 企业版合并申请（2026-11-26）：谁发起、谁结束的，要谁同意、从谁转来；不建外键
  ["EntMergeRequest", "byUserId"],
  ["EntMergeRequest", "endedById"],
  ["EntMergeApprover", "userId"],
  ["EntMergeApprover", "fromUserId"],
  // 企业版单日放回上限审批单（迁移 199）：谁申请、谁审批、谁决定；不建外键
  ["EntReleaseCap", "userId"],
  ["EntReleaseCap", "approverId"],
  ["EntReleaseCap", "decidedById"],
  // 历史留存划转申请（T-0219）：申请人、审批人、决定人；不建外键
  ["EntLegacyTransfer", "byUserId"],
  ["EntLegacyTransfer", "approverId"],
  ["EntLegacyTransfer", "decidedById"],
  // 手填原因的类别（T-1041）：写原因的人、改类别的人；不建外键
  ["EntReasonClass", "authorId"],
  ["EntReasonClass", "editedById"],
  // 没联系上记录（T-1372）：记的时候的负责人；不建外键
  ["EntNoReach", "ownerId"],
  // 删除申请（T-1025）：申请人、处理的人；不建外键
  ["EntProjectNote", "ownerId"],
  ["EntDeleteRequest", "byUserId"],
  ["EntDeleteRequest", "decidedById"],
  // 分错业务线（T-0435）：提交人、处理的人、接手人；不建外键
  ["EntLineFix", "byUserId"],
  ["EntLineFix", "decidedById"],
  ["EntLineFix", "toUserId"],
  // 企业版客户背调（2026-11-12，migrations/183）：谁发起的，不建外键
  ["EntCustomerResearch", "createdById"],
  // 跨负责人项目合并申请（2026-11-28，迁移 20261203210100-ent-project-merge-request）：不建外键。confirmerIds 是 JSON 快照（确认人 id 在里面），不随改指走，确认时以现算 ∪ 存的为准
  ["EntProjectMergeRequest", "byUserId"],
  ["EntProjectMergeRequest", "fromOwnerId"],
  ["EntProjectMergeRequest", "intoOwnerId"],
  ["EntProjectMergeRequest", "endedById"],
  // E-850 重复咨询 v1：不建外键
  ["EntRepeatTodo", "ownerId"],
  ["EntRepeatTodo", "triggerUserId"],
  ["EntRepeatTodo", "memberUserId"],
  ["EntRepeatEntry", "userId"],
  ["EntRepeatEntry", "ownerId"],
  ["EntRepeatCreateGate", "userId"],
  ["EntRepeatCreateGate", "approverId"],
  ["EntRepeatCreateGate", "decidedById"],
];

/**
 * 唯一约束撞车时按「同名就是同一个」合并的表（探针场景 ②）：两边都留 id 小的那个，另一个的引用改过去。
 * 值 = 唯一的那一列，和指向这张表的列。
 */
export const 同名合并: Record<string, { 列: string; 被指: [string, string][] }> = {
  Channel: { 列: "name", 被指: [["Customer", "channelId"], ["Customer", "attributionChannelId"]] },
};

/**
 * 指向客户的列（2026-10-20 合并重复客户）：合并时把被合并那位名下的挪到留下的那位，回放时引用了被合并那位的改挂过去。
 * 主键就是客户编号的那几张（公海、领取记录、外贸档案）不在这里：一位一行，被合并那位的那一行跟着它删，不挪
 */
export const 指向客户的列: [string, string][] = [
  ["Contact", "customerId"],
  ["Lead", "customerId"],
  ["Opportunity", "customerId"],
  ["Contract", "customerId"],
  ["FollowUp", "customerId"],
  ["Task", "customerId"],
  ["FollowPlan", "customerId"],
  ["Project", "customerId"],
  ["Customer", "referrerCustomerId"],
  ["Customer", "attributionCustomerId"],
];
export const 一位一行的表 = ["CustomerPool", "CustomerClaim", "CustomerExtra", "CustomerCreator"];

/** 桌面端模板库里固定种的账号（每台电脑 id 一样）。进团队前：管理员改身份，没用过的占位账号删掉 */
export const 模板占位账号 = ["zhangsan", "lisi"];
