/**
 * 字段覆盖审计：表里有的字段，要么能改，要么说清为什么不能改。
 *
 * 起因是「渠道负责人」——schema 里有、列表和详情页都显示、却没有任何地方能改，
 * AI 被问到时只好编一个不存在的入口。这种"有字段却改不了"的缺口不该靠人肉发现。
 *
 * 这条测试把每个模型的标量字段分成四类，**四类之外的字段一律让测试挂掉**：
 *   可写      —— 有 server action 能写它（人和 AI 都走这条路）
 *   派生/只读 —— 由系统算出来或系统打上的，写它就是破坏一致性，逐个写明理由
 *   系统事实  —— 记「事情是怎么发生的」（来源、导入批次、分配方式这类）：该由系统在那一刻写，不靠人填。
 *                **必须列出写它的系统路径**（仓库里的文件），审计逐个核那个文件还在写它；一条写入方都没有的，单独报出来
 *   已知缺口  —— 明知有洞、还没补：也要写明，让它一直显眼，而不是悄悄躺着
 * 新加字段时必须归到某一类，否则这里就红。
 *
 * 系统事实这一类是 11-17 复盘第 6 类加的：「客户分配」能手改，审计只算它「可写」就放过了；
 * 可它记的是「客户怎么到销售手上」，该由系统在分配时写，却没有任何系统路径写它，导入也没这一列，
 * 正式库 8 万多位客户里只有 1 位有值。所以系统事实的字段即使也能手改（同时在 可写 里），照样要列系统写入方。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

/** 从 schema.prisma 读出每个模型的标量字段（去掉 id / 时间戳 / 关系对象） */
function 标量字段(): Record<string, string[]> {
  const s = fs.readFileSync(path.resolve(__dirname, "../prisma/schema.prisma"), "utf8");
  const models = [...s.matchAll(/model (\w+) \{([\s\S]*?)\n\}/g)];
  const names = new Set(models.map((m) => m[1]));
  const out: Record<string, string[]> = {};
  for (const [, name, body] of models) {
    out[name] = body
      .split("\n").map((l) => l.trim())
      .filter((l) => l && !l.startsWith("//") && !l.startsWith("@@"))
      .map((l) => l.split(/\s+/)).filter((p) => p.length >= 2)
      .filter((p) => !/^(id|createdAt|updatedAt)$/.test(p[0]))
      .filter((p) => !names.has(p[1].replace(/[\[\]?]/g, "")))
      .map((p) => p[0]);
  }
  return out;
}

/** 可写：对应的 server action 接收这个字段 */
const 可写: Record<string, string[]> = {
  // 企业版组织架构（2026-10-24）：设置 → 组织架构（settings/org-actions.ts）
  EntDept: ["name", "parentId"],
  EntMember: ["deptId", "bizRole", "line", "bothLines", "canCoach", "managerId", "dottedManagerId", "noSettings"],
  // 岗位接任（T-0565②）：设置 → 组织架构「岗位接任」（settings/post-handover-actions.ts）
  EntPostHandover: ["fromUserId", "toUserId", "operatorId"],
  // 企业版线索分配（2026-10-24）：leads/assign-actions.ts 的 分配线索 / 设配额
  EntLeadAssign: ["leadId", "toUserId", "line", "kind"],
  EntLeadQuota: ["userId", "quota"],
  // 企业版卡点（11-01 改版）：actions/blocker-actions.ts 的 发布（类型、影响、标题、描述、资源申请）/ 我已完成（最后一位写解决方案、解决结果）
  EntBlocker: ["type", "impact", "title", "description", "resourceRequest", "solution", "result"],
  // 我已完成时写的备注（blocker-actions.ts 完成卡点Action）
  EntBlockerClaim: ["note"],
  // 阻碍原因字典：设置 → 项目模式 → 阻碍原因（blocker-actions.ts 新增 / 改名 / 改状态 / 合并）
  EntBlockerReason: ["name", "status"],
  // 记项目沟通填的下一步时间（projects/actions.ts 记项目沟通Action）
  EntFollowUpMeta: ["nextAt"],
  // 企业版教练主题（11-17）：发起时填主题、内容，回复时填内容（customers/[id]/coach-topic-actions.ts）；发出后都不能改
  EntCoachTopic: ["title", "body"],
  EntCoachReply: ["body"],
  // 老手点评「改一句」填的改后那句（T-0664）
  EntCoachEdit: ["revised"],
  // 打法（T-0670）：话术库「打法」页签里填；退回时填意见（packs/coach/ui/playbook-actions.ts）
  EntPlaybook: ["title", "bizLine", "stage", "signal"],
  EntPlaybookVersion: ["judge", "say", "avoid", "rejectNote"],
  // 打法把关打分（T-1817）：分和意见由人填（playbook-actions.ts 打法打分）
  EntPlaybookScore: ["score", "note"],
  // 话术库（2026-12-11）：新建 / 编辑话术、场景改名（script-library/actions.ts → packs/coach/lib/script-lib.ts）
  EntScript: ["title", "body", "sceneId", "bizLine"],
  EntScriptScene: ["name"],
  // 录音加精（2026-12-11）：提名理由、驳回理由由人填（script-library/star-actions.ts → packs/coach/lib/recording-star.ts）
  EntRecordingStar: ["note", "rejectNote"],
  // 能力打分（2026-12-13）：上级 / 本人打的五项分（skill-score/actions.ts 提交能力分 → packs/coach/lib/skill-score-entry.ts）
  EntSkillScore: ["cognition", "expertise", "relationship", "negotiation", "execution"],
  // 企业版沟通标记（2026-10-26）：记项目沟通 / 建档向导一起写，沟通弹窗里选阶段、选客户是否明确回复
  EntFollowUpMark: ["phase", "replied"],
  // 企业版提成（2026-10-26）：projects/commission-actions.ts 的 存项目底价 / 存提成分配
  EntCommission: ["basePrice"],
  EntCommissionSplit: ["userId", "percent"],
  // 自定义费用字段（1217A-187）：设置页 packs/finance/lib/fee-fields-admin.ts 的 加 / 改 / 停启 / 排序 费用字段；项目上的值 packs/finance/lib/fee-values.ts 存项目费用值
  EntCustomFeeField: ["name", "sortOrder", "enabled", "fillRoles", "viewRoles"],
  EntProjectFeeValue: ["amount", "currency"],
  // 企业版线索有效性验证（2026-10-29，P12）：projects/actions.ts 的 线索初判 / 市场复核 / 销售终验 / 总管理终判 收的说明和无效原因
  EntLeadVerify: ["invalidReason", "verifyNote", "reviewNote", "disputeNote", "finalNote"],
  // 企业版项目回款（2026-10-31，迁移 100）：projects/payment-actions.ts 的 记回款（只加、删，不改）
  EntProjectPayment: ["paidAt", "currency", "amount"],
  Customer: ["name", "phone", "school", "grade", "major", "channelId", "referrerCustomerId", "salesOwnerId", "channelOwnerId", "followStatus", "decisionStatus", "custStatus", "expectedSignAt", "remark",
    // 企业版客户改版（2026-10-29，迁移 072）：客户表单 saveCustomer 的 企业资料
    "shortName", "addrCountry", "addrProvince", "addrCity", "addrDistrict", "assignWay",
    // 企业版客户类型（2026-10-29，迁移 092）：客户表单 / 行内改 / 导入
    "customerType",
    // 企业版客户属性（2026-10-31，迁移 104，F-客户-04）：客户表单 / 行内改
    "customerAttr",
    // 企业版客户地址第五格「客户地址」（2026-10-29，迁移 091，P14 第 7 条）：客户表单 saveCustomer 的 企业资料
    "addrDetail",
    // 企业版客户业务线（2026-11-01，迁移 106，清单 A1）：客户表单 saveCustomer 的 企业资料（内贸 / 外贸 / 暂不分配）
    "bizLine",
    // 企业版渠道触点（迁移 116，P-渠道-08）：客户表单 / 建档向导 / 首页 AI 建档的 saveCustomer（公司资源 / 客户介绍）
    "touchpoint"],
  // 渠道改版（2026-10-29）：渠道表单收 渠道属性 / 渠道名称 / 结束日期；全称还是 name
  Channel: ["name", "phone", "remark", "channelOwnerId", "active", "attr", "platform", "endDate", "strategies", "balanceLine", "balanceLineCurrency"],
  // 企业版主渠道（2026-11-08 渠道两层）：渠道页「主渠道」里建、改名、拨开关（channels/actions.ts 的 saveMainChannel / toggleMainChannel）
  // 11-10（迁移 118）：主渠道自己的负责人、渠道属性（获客方式），同一个 saveMainChannel 收
  EntChannelMain: ["name", "allowSub", "selfDev", "category", "active", "ownerId", "attr"],
  // 企业版渠道投入（2026-10-29）：渠道详情抽屉里录一笔（channels/actions.ts 的 addChannelInvest）
  EntChannelInvest: ["amount", "currency", "date", "remark"],
  Lead: ["name", "contact", "phone", "email", "industry", "source", "status", "remark", "ownerId"],
  Contract: ["customerId", "amount", "signedAt", "remark"],
  // 企业版联系人改版（2026-10-29，迁移 073）：联系人表单 saveContact 收性别 / 生日 / 爱好 / 地址
  Contact: ["name", "position", "phone", "email", "wechat", "isPrimary", "remark", "customerId", "gender", "birthday", "hobby", "address"],
  // 企业版联系人的联系方式（2026-10-29）：联系人表单 saveContact 的 号码们（号码类型 + 号码），整份换
  ContactMethod: ["kind", "value"],
  // 企业版关联客户（2026-10-29，迁移 075）：客户页「关联客户」卡（customers/[id]/link-actions.ts 的 关联客户 / 改关联说明）
  EntCustomerLink: ["otherId", "note"],
  // 企业版联系人挂多位客户（2026-10-29，迁移 090）：联系人卡「挂到别的客户」（customers/[id]/contact-link-actions.ts 的 挂到客户 / 改挂靠说明）
  ContactCustomer: ["customerId", "note"],
  // 企业版项目关联客户 / 联系人（2026-10-29 P17，迁移 094 / 095）：项目页「关联客户」「关联联系人」卡（projects/relate-actions.ts）
  ProjectCustomer: ["customerId", "roles"],
  ProjectContact: ["contactId", "roles", "stance"],
  // 未归属联系人：联系人页上点开改资料（saveUnassignedContact）
  UnassignedContact: ["name", "position", "phone", "email", "wechat", "remark"],
  // 商机（2026-11-11）：商机框 saveOpportunity 删了（企业版只用项目，走不到）；表和老数据留着，下一步删表时整组从这里拿掉
  Opportunity: ["name", "amount", "stage", "status", "probability", "expectedDealAt", "remark", "customerId", "ownerId"],
  // 币种（2026-10-03）：saveContract 收 currency，签约的精确金额跟着 amount 一起写（商机那边同上，入口已删、表还在）
  OpportunityMoney: ["currency"],
  ContractMoney: ["currency", "amountExact"],
  // 报价明细（2026-10-03）：一行五个字段。写入口连同开关 2026-11-11 删了（报价挂在商机上，企业版没有商机）；表留着等删表那一步
  QuoteLine: ["product", "spec", "qty", "unit", "unitPrice"],
  // 客户的外贸档案（2026-10-05）：客户表单 saveCustomer 的 extra、记录页 patchCustomer 单格改、导入、线索转客户
  // 2026-10-16 加客户等级、官网：同样走 saveCustomer 的 extra、patchCustomer、导入
  CustomerExtra: ["country", "whatsapp", "wechat", "email", "source", "level", "website", "alibabaId"],
  // 外贸订单 / 供应商整套 7 张表 2026-10-29 删了（迁移 066），这里和 派生 里都不再列
  // 团队版项目模式 1a（2026-10-23）：建档向导、项目详情（编辑项目 / 改节点 / 勾交付 / 项目组）、设置里的「项目模式」一栏
  Project: ["aiLevel", "name", "contactId", "ownerId", "phase", "node", "result", "exceptionCategoryId", "exceptionReason", "balanceSettled", "acceptancePassed", "amount", "currency", "remark", "expectedDealAt", "channelId",
    // 指定回复时间（企业版 11-17，迁移 148）：新建时填、详情「指定回复」就地改（lib/flows/edit-project.ts 改项目）
    "replyStartAt", "replyEndAt",
    // 企业版项目画像（P11，迁移 087）：详情页「项目画像」卡改一项存一项（projects/actions.ts 改项目画像Action → lib/project/profile.ts）
    "budgetLevel", "priceSense", "decisionChain", "demandStatus", "productNeeds",
    // 企业版项目画像加 7 项单选（迁移 102）：同一张「项目画像」卡，同一条路径
    "purchaseCycle", "productFit", "valueFit", "decisionReach", "competitor", "deployFit", "siteStatus",
    // 企业版项目级别、所在地四格 + 详细地址（P11 定稿 -2 版，迁移 093；location 是 087 加的，现在当详细地址）：编辑项目框（编辑项目 → lib/flows/edit-project.ts 改项目）
    "level", "addrCountry", "addrProvince", "addrCity", "addrDistrict", "location",
    // 企业版项目标签（迁移 153，F-项目-14）：和级别各自一列，编辑项目框、详情就地改、完成节点框（编辑项目 → lib/flows/edit-project.ts 改项目）
    "projTag",
    // 企业版成交需求、合同金额 + 币种、定金金额 + 币种（迁移 097）：编辑项目框（编辑项目 → lib/flows/edit-project.ts 改项目），导入（enterprise-import/project-target.ts 建项目 / 改项目）
    // 企业版签约日期（迁移 20261217010000，188 / 193）：详情就地改（存签约日期 → lib/project/sign-date-db.ts）、推进到订单的弹窗里一起填（改节点 选项.签约日期，lib/project/db.ts）
    "signDate",
    "dealDemand", "contractAmount", "contractCurrency", "depositAmount", "depositCurrency",
    // 企业版居间费、其他费用（迁移 203，E-628）：编辑项目框、详情就地改（编辑项目 → lib/flows/edit-project.ts 改项目，和合同金额同一路径）
    "brokerFee", "otherFee",
    // 企业版痛点标注、合同状态（迁移 101）：编辑项目框（编辑项目 → lib/flows/edit-project.ts 改项目）；合同状态新建项目时写「起草中」
    "painPoints", "contractStatus",
    // 企业版备货状态、物流状态、物流单号（迁移 154，客户 11-19）：交付卡就地改、编辑项目框、完成节点框（编辑项目 → lib/flows/edit-project.ts 改项目）
    "stockStatus", "logisticsStatus", "trackingNo"],
  ProjectMember: ["roleId"],
  ProjectRole: ["name", "active"],
  ProjectExceptionCategory: ["name", "active"],
  // 企业版选项字典（2026-10-26）：设置 → 项目模式 → 企业选项（settings/ent-dict-actions.ts）
  EntDictItem: ["name", "active"],
  FollowUp: ["type", "title", "content", "status", "duration", "occurredAt", "dueAt", "participants", "customerId", "contactId", "opportunityId", "method", "initiator"],
  Task: ["title", "dueAt", "done", "customerId"],
  FollowPlan: ["subject", "plannedAt", "method", "done", "customerId"],
  // 对话历史：人能改的只有标题（重命名）。其余是系统打的，见下面「派生」
  AiConversation: ["title"],
};

/** 派生 / 只读：写明为什么不能直接改 */
const 派生: Record<string, Record<string, string>> = {
  // 批量操作记录的对象清单（1213A-B3，迁移 20261213200100）：只由 recordAudit 在写批量日志时一并记（lib/audit-targets.ts）和回填脚本写，不给人改
  AuditLogTarget: {
    auditLogId: "哪一条批量操作日志（AuditLog.id），写日志时系统带上",
    entity: "涉及的对象类型（Customer / Project），写日志时系统带上",
    entityId: "涉及的那一位客户 / 那一个项目的 id，写日志时系统逐个记下",
  },
  // 5.3 沟通无感录入入站采集表（迁移 20261205160000-inbound-communication-ingest）：回调与上传入口幂等落一行，后续解析推进状态，不给表单手改单格
  InboundCommunicationIngest: {
    channel: "从哪条入站通道进来（飞书 / 网页语音 / 手机语音等），落库时按入口定",
    externalMessageId: "外部消息或事件唯一 ID，幂等去重键，落库时定",
    senderExternalId: "发送人在外部通道的身份 ID（如飞书 open_id），回调落库时抄",
    rawContent: "入站原文或去敏后的事件载荷 JSON，落库时原样记账，不给手改",
    attachmentRef: "随消息带来的外部媒体键或站内附件引用 JSON，落库时系统提取",
    receivedAt: "服务端收到入站消息的时刻，系统打上",
    status: "pending → processing → draft → confirmed / discarded / failed，随解析与确认流程由系统推进",
    customerId: "自动匹配或确认入库时关联的客户 ID（未认出为空），不由表单直接编辑此表",
    projectId: "自动匹配或确认入库时关联的项目 ID（未关联为空），不由表单直接编辑此表",
    followUpId: "直写成功后系统记下建出来的那条跟进 id，不给手改",
    draftJson: "系统解出的文字、模型出的跟进卡、候选客户与没写的原因，发送人本人挑客户时读，不给手改",
  },
  // 企业版客户背调（2026-11-12，迁移 134）：跑完由服务端存一行（lib/research/ent-store.ts 存企业背调），只加不改
  EntCustomerResearch: {
    customerId: "背调的是哪位客户，发起时从客户页带来、服务端判过能编辑",
    state: "整份背调状态 JSON，背调跑完系统存",
    report: "按背调状态生成的报告正文，系统算",
    createdById: "发起背调的人，当前登录账号",
    createdByName: "发起人当时的名字，从当前登录账号抄",
    usage: "这次搜了几次、读了几页等用量摘要，系统记",
  },
  EntDept: { sort: "新建时排在同一级最后，系统算" },
  // 按人停表（T-0423 前半）：服务端读写函数在 lib/enterprise/stop-clock-settings.ts，界面和 server action 是后半，补上后挪进「可写」
  EntReceiveLeave: { userId: "请假的人：本人改自己的，服务端函数按操作人定，不让人填", startDay: "请假开始日（北京日），后半界面的日期选择写入；现只有服务端函数", endDay: "请假结束日（北京日），同上" },
  EntReceiveDay: { userId: "点亮 / 点灭的人，按操作人定", day: "点亮 / 点灭的那一天（北京日），后半界面的日历点选写入；现只有服务端函数", receive: "点亮 = true、点灭 = false，同上" },
  EntReceiveVersion: { userId: "哪个人的设置版本，服务端按操作人定", effectiveAt: "这份设置从哪一刻起生效，服务端取改设置那一刻", snapshot: "那一刻的开关 + 请假 + 按天例外快照，服务端算，不让人填" },
  EntMember: { userId: "哪个账号，一人一行；设成员时按账号定，不改" },
  EntPostHandover: { operatorId: "做岗位接任登记的人，当前登录账号", snapshot: "登记当时由系统取原岗位人已停用的直属下属存下，不手填、不改（要变就撤销重登记）" },
  EntLeadAssign: {
    fromUserId: "分之前线索在谁名下，分配时从线索上抄过来",
    byUserId: "点分配的那个人，当前登录账号",
    counted: "算不算进当月配额，按线索种类和设置算出来",
    month: "分配那一刻的年月，按业务钟算（企业版北京时间），每月清零靠它",
    slot: "分配那一刻属于日常 / 夜间 / 休息日，按公司日历和免打扰设定现算后记下（assign-slot.ts），不让人填",
    projectId: "分的是哪个项目（企业版新线索=项目的线索阶段），从被分的那条项目上来",
  },
  EntLeadQuota: { setById: "最后改配额的人，当前登录账号" },
  Channel: {
    balanceLowAt: "余额第一次低于提醒线时系统记下的时刻，回到线上清空，同一次低只提醒一次（balance-notice.ts）",
    createdById: "新建时打上当前登录账号；批量导入时按表里「创建人」对上的员工，对不上留空",
    mainId: "按选的主渠道（platform）找到的那一行，表单里不直接交 id；客户表单就地建的按名字当场挂（channel-main.ts 建渠道挂主）",
  },
  EntChannelMain: { sort: "新建时排在最后，系统打的；清单顺序由落库脚本定，界面不改" },
  EntChannelInvest: { channelId: "哪个渠道，在那个渠道的详情里录，不改", userId: "录的那个人，当前登录账号" },
  EntFollowUpMark: { followUpId: "主键：标的是哪条沟通（一条沟通只挂一个项目，一行一条）", projectId: "哪个项目，记沟通时跟 FollowUpProject 一起写" },
  EntCommission: {
    projectId: "哪个项目，一个项目一行；存项目底价时按项目定，不改",
    updatedById: "最后改项目底价的人，当前登录账号",
    basePriceCurrency: "填 / 改底价时提成卡显示的成交币种（订单阶段取订单展示金额的币种，商机阶段取项目币种），存项目底价时系统写，清底价一起清；旧数据为空（迁移 201）",
    fixedAt: "赢单（进订单阶段）那一刻打上，企业版进了订单不能退，之后不变",
    fixedDeal: "赢单时的成交金额，从项目金额抄过来",
    fixedBase: "赢单时的项目底价",
    fixedRateBase: "赢单时设置里的底价比例",
    fixedRatePremium: "赢单时设置里的溢价比例",
    fixedTotal: "赢单时按上面几项算出来的实际提成",
    fixedMode: "赢单（固定提成）时负责人按哪个结算口径（空 = 结算底价；结算金额 = 成交金额 × 比例），固定那一刻系统写，之后不变（T-0497）",
    fixedRateAmount: "结算金额口径固定时设置里负责人的结算金额比例，固定那一刻系统写，之后不变",
    fixedCurrency: "结算金额口径固定时的成交币种，固定那一刻系统写，之后不变",
    fixedPremiumTiers: "固定时负责人的溢价档位（设置里按人配的那张表），固定那一刻系统写，之后不变（T-0698）",
    fixedTierFxRate: "外币项目固定时拿来比档的赢单日汇率，固定那一刻系统写，之后不变（T-0698）",
    fixedFormula: "按自定义公式固定时的快照（公式、每项的值、汇率），固定那一刻系统写，之后不变（T-0699）",
    fixedOwnerId: "固定提成那一刻的项目负责人，系统写，之后换负责人不变（T-1291）",
    fixedShares: "固定提成那一刻每人分到多少的快照，系统写；总管理改分配、更正合计时一起重写（T-1291）",
  },
  EntProjectFeeValue: {
    fieldId: "哪个费用字段，第一次填这一格时定，不改", projectId: "哪个项目，第一次填这一格时定，不改", updatedById: "最后改的人，当前登录账号",
  },
  EntCommissionSplit: {
    projectId: "哪个项目；分配按项目整份存",
    setById: "最后改这一份的人，当前登录账号",
  },
  EntLeadVerify: {
    projectId: "哪个项目，一个项目一行；第一次初判时按项目建，不改",
    verdict: "线索判定，按四步走到哪一步系统算（lib/project/lead-verify.ts），人点的是有效 / 无效 / 还需培育，不直接填",
    pending: "等哪一步，按判的结果、「市场复核」规则和组织里有没有市场管理系统算",
    verifiedById: "销售初判的人，当前登录账号",
    verifiedAt: "销售初判那一刻",
    reviewResult: "市场复核点的有效 / 无效，按按钮记，不是自由填",
    reviewedById: "市场复核的人，当前登录账号",
    reviewedAt: "市场复核那一刻",
    salesAck: "销售终验点的接受复核 / 提交异议，按按钮记",
    ackedAt: "销售终验那一刻",
    finalResult: "最终结果，市场判无效 / 总管理终判 / 直接判有效推进时系统写",
    finalById: "定最终结果的人，当前登录账号",
    finalAt: "定最终结果那一刻",
  },
  EntLeadVerifyLog: {
    projectId: "哪个项目，每一步系统记一行",
    step: "哪一步，系统按调用的是哪个 action 记",
    verdict: "这一步判的，按按钮记",
    reason: "无效原因，从判无效那一步抄过来",
    note: "这一步的说明，从那一步收的说明抄过来",
    userId: "点的那个人，当前登录账号",
    at: "点的那一刻",
  },
  EntLeadQuotaBonus: {
    userId: "加给谁：最终判无效那条线索的负责人",
    month: "加在哪个业务月（北京时间），每月清零靠它",
    count: "这个月因线索最终无效加了几条配额，系统累加",
  },
  Opportunity: { activityAt: "最近业务推进时间；转交负责人保留，业务字段/报价变化时刷新，老数据为空沿用原修改时间" },
  Customer: {
    expectedSignOn: "预计签约原日历日，随保存/导入/同步保留；旧数据未知为空",
    attributionChannelId: "推荐链往上两代算出来的，改推荐人它就跟着变",
    attributionCustomerId: "同上",
    lastFollowAt: "最近一条跟进的时间，记跟进时自动维护",
    deletedAt: "企业版删除时打上（进回收站），恢复时清掉；30 天后连行真删，不给改（lib/enterprise/soft-delete.ts）",
    poolInvalidAt: "企业版统一公海：actions/pool-mark-actions.ts 的 标无效客户 / 恢复有效客户打上和清掉，不随客户资料编辑",
    poolReturns: "企业版统一公海：主动退回公海时系统累加（放进公海 / 放回项目公海），撤销放进时减回，不许手工改",
    archiveTier: "企业版归档档位（迁移 114，M-导入-23）：只由导入写（enterprise-import 的「归档档位」列），详情页只读显示，空 = 不是归档导入来的",
    customerNo: "客户编号（迁移 146）：建客户时从计数表取号（lib/customer-no.ts），存量由回填脚本补；一经发出不改、不复用，导入也不收这一列",
  },
  // 客户编号计数（迁移 147）：只有一行，取号时 +1，回填脚本补完推到最大号；不给改，改了就会发重号
  CustomerNoSeq: { n: "客户编号计数：取号时系统 +1（lib/customer-no.ts 取客户编号），回填脚本推到最大号；不给改" },
  Lead: {
    convertedAt: "convertLead 转化时打上",
    customerId: "转化后指向新建的客户，由 convertLead 设置",
  },
  Task: { dueOn: "仅日期的原日历日，保存时派生并随同步保留", dueHasTime: "明确钟点选择；旧数据未知为空", doneAt: "toggleTask 完成时打上", ownerId: "创建者，不做转派" },
  OpportunityClose: {
    opportunityId: "哪个商机，变成赢单或丢单时一起写",
    closedAt: "赢单 / 丢单的那一刻，系统打上；回到进行中就删掉这一行",
  },
  OpportunityMoney: { opportunityId: "哪个商机，原来 saveOpportunity 新建 / 改币种时一起写（入口 2026-11-11 删了）" },
  ContractMoney: { contractId: "哪一笔签约，saveContract 保存时一起写" },
  // 2026-10-04 L-007：整行是登记签约勾了赢单时系统记下的，删签约时据此退回，没有单改某一格的入口
  ContractWin: {
    opportunityId: "哪个商机，saveContract 勾了赢单时一起记；商机之后离开赢单就删掉这一行",
    contractId: "哪一笔签约赢下的，删这笔签约时据此退回商机",
    prevStage: "赢单之前的阶段，系统记下，退回时用",
    prevProbability: "赢单之前的概率，同上",
  },
  Quote: {
    opportunityId: "哪个商机，saveOpportunity 带报价时一起写",
    quotedAt: "这一版报价记下的那一刻，系统打上；改价另记一版，不改旧的",
    currency: "报价那一刻商机的币种，跟着商机走",
  },
  QuoteLine: { quoteId: "属于哪一版报价", sort: "这一版里的第几行，按界面上的顺序打上" },
  CustomerExtra: { customerId: "哪位客户的档案，一位一行" },
  // 公海（第 6 块）：整行是「放进 / 领取」两个动作的结果，没有单改某一格的入口
  CustomerPool: {
    customerId: "哪位客户，有这一行 = 在公海；放进公海时建、领取时删",
    userId: "谁放进去的，放进公海时打上；自动掉进去的为空",
    reason: "手动 / N 天没跟进自动放进，系统打上",
    at: "放进去的那一刻，系统打上",
    phoneIncomplete: "企业版三态到期自动进公海时系统查号码，空的 / 不对的打上「号码不全」（迁移 130），公海按它筛",
    prevCustStatus: "放进公海前客户存的状态，企业版手动放进公海时系统记，撤销放进时原样还回（迁移 168，cust-status-undo.ts）",
  },
  CustomerClaim: {
    customerId: "哪位客户，领取时建 / 覆盖",
    userId: "谁领的，领取时打上",
    at: "领走的那一刻，自动掉公海从它算起",
    prevCustStatus: "出客户公海前客户存的状态，企业版领取 / 分配时系统记，撤销时原样还回（迁移 169，cust-status-undo.ts）",
  },
  // 公海认领评级（T-1176）：两张整行都是系统按评级和领取规则写的（lib/biz-core/pool-rating-db.ts），没有人手改的入口
  CustomerPoolRating: {
    customerId: "哪位公海客户，重算评级时系统建",
    grade: "认领评级 A / B / C，系统按评级规则算",
    score: "评级分数，系统按评级规则算",
    basis: "打分依据，系统算分时一起写",
    reason: "给人看的固定理由说法，系统按依据生成",
    needCheck: "要不要先核对资料，系统按名字、号码、跟进记录判",
    version: "评级口径版本，系统打上，口径换了重算",
    at: "算这次评级的时刻，系统打上",
  },
  CustomerPoolRatingClaim: {
    customerId: "哪位客户，领取 / 分配换负责人时系统记一行",
    toUserId: "领到或分给谁，换负责人那一刻系统记",
    byUserId: "谁操作的领取 / 分配，当前登录账号",
    kind: "领取还是分配，系统按调用的动作记",
    grade: "领取时已存的评级，系统照抄，没算过留空",
    score: "领取时已存的分数，系统照抄，没算过留空",
    version: "当时的评级口径版本，系统照抄",
    at: "领取 / 分配的那一刻，系统打上",
  },
  // 合并重复（2026-10-20）：两张都是一个动作的结果，没有单改某一格的入口
  CustomerMerge: {
    fromId: "被合并掉的那位，合并时打上（= id）",
    intoId: "留下的那位，合并时打上",
    fromName: "被合并那位原来的名字，合并时打上，给人看",
    fromOwnerName: "被合并那位原来的负责人，合并时打上，给人看",
    userId: "谁合并的，合并时打上",
    at: "合并的那一刻，系统打上",
  },
  CustomerNotDupe: {
    customerId: "两位里编号小的那位，标「不是同一个人」时打上",
    otherId: "另一位，同上",
    userId: "谁标的，标的时候打上",
    at: "标的那一刻，系统打上",
    undoneAt: "撤销标记的那一刻（企业版疑似重复清单），撤的时候打上；再标时清空",
    undoneById: "谁撤的标记，撤的时候打上；再标时清空",
  },
  ContractOwner: {
    contractId: "哪一笔签约，saveContract 新登记时一起建",
    salesOwnerId: "签约那一刻客户的销售负责人，新登记时打上；业绩按它算，之后不跟着换人",
    channelOwnerId: "签约那一刻客户的渠道负责人，同上",
  },
  UnassignedContact: {
    wasPrimary: "移出时保存原关键身份；空值表示旧数据未知，挂回原客户可预选恢复，换客户不默认接管关键身份",
    ownerId: "移出或保留联系人时记录操作者，权限隔离使用；不允许表单转派",
    fromCustomerId: "detachContact 移出时记下原来是谁的，挂回原处时接回跟进记录用",
    fromCustomerName: "同上，给人看（那位之后可能被删）",
    followUpIds: "detachContact 移出时记下原来指着他的跟进记录",
    snapshot: "detachContact 移出时拍下的整份资料，挂回时照它还原；不给改",
    detachedAt: "移出的时刻，系统打上",
    createdById: "移出时从 Contact.createdById 带进来（迁移 182，P-挂靠-03 贡献人），挂回时带回去；不给改",
  },
  FollowPlan: { plannedOn: "仅日期的原日历日，保存时派生并随同步保留", plannedHasTime: "明确钟点选择；旧数据未知为空", ownerId: "创建者，不做转派", doneAt: "实际完成时系统记录；撤销完成清空，旧记录未知则为空，不允许手工伪造" },
  Contact: { deletedAt: "企业版删除时打上（进回收站），恢复时清掉；30 天后连行真删，不给改（lib/enterprise/soft-delete.ts）", createdById: "首次录入的账号（贡献人，P-挂靠-03，迁移 135）：交互新建、导入（原表创建人对上在职账号，否则导入账号）都打上，永久保留，不给改。受限详情认「自己建的、且不是主联系人」才能改" },
  FollowUp: { dueOn: "仅日期原日历日，随派生待办/撤销保存", dueHasTime: "明确钟点选择；旧数据未知为空", ownerId: "记录人，不做转派", deletedAt: "企业版删除时打上（进回收站），恢复时清掉；30 天后连行真删，不给改（lib/enterprise/soft-delete.ts）" },
  AiConversation: {
    ownerId: "问的人，落库时打上。对话只有自己看得见，转派没有意义",
    scope: "在哪一页问的，新建那条对话时打上。一条对话在哪一页开的，之后不会变——面板按它翻这一页的历史",
    lastAskedAt: "最后一次提问的时间，落一轮时自动维护——排序按它",
    projectId: "项目那一层这一版只有表没有界面（列必须现在就建，migrations 只能加表不能加列）",
    pinnedAt: "置顶。同上，列先留着，界面下一版再长出来",
    archivedAt: "归档。同上；眼下删对话是真删，不是归档",
  },
  AiMessage: {
    conversationId: "属于哪条对话，落库时定，之后不换",
    role: "user 还是 assistant，由落库那一刻决定",
    text: "问了什么、答了什么。**不给改**：能改的历史就不是历史了",
    model: "这一答用的哪个模型，系统记的",
    ms: "这一答用了多久，系统记的",
    steps: "工具调用轨迹，系统记的",
    refs: "这一答读到的记录，系统记的",
  },
  AiProject: {
    name: "这一版只有表、没有界面，见 AiConversation.projectId",
    brief: "同上",
    ownerId: "同上",
    archivedAt: "同上",
  },
  /*
    导入批次这两张表**整体只读**。它们是一次导入发生过什么的账，
    而账能改的话，撤销就不再可信——撤销照着这里的记录走，
    改一条 before 就能让撤销把别的值写进人家的档案。
    人在界面上能做的只有一件：撤销一整批（revertedAt）。
  */
  ImportBatch: {
    at: "导入发生的时刻，落库时打上。撤销要拿它和客户的 updatedAt 比，改了就比错了",
    userId: "谁导的，落库时打上",
    userName: "同上，冗余存一份，成员被删也还认得出是谁",
    fileName: "导的哪个文件，落库时打上。只存文件名，不存内容",
    sheetName: "第几张工作表。眼下只读第一张，这一列先留着（migrations 只能加表不能加列）",
    created: "这一批建了几条，执行完写一次",
    updated: "补空了几条，同上",
    skipped: "跳过几条，同上",
    failed: "没进来几条，同上",
    revertedAt: "撤销时打上。**这是这两张表上唯一一处人能触发的改动**，而且只能从没值变成有值",
  },
  ImportRow: {
    batchId: "属于哪一批，落库时定",
    customerId: "这一行落到了哪位客户身上，落库时定",
    kind: "create 还是 update，落库时定——撤销按它决定是删还是还原",
    before: "补空之前那几格是什么。**不给改**：撤销照着它还原，能改就等于能让撤销写任意值",
    writtenAt: "写完那一刻客户的 updatedAt，落库时定——撤销拿它判断之后有没有人改过",
  },
  /*
    企业版导入（2026-10-24，lib/enterprise-import/）：飞书 / 钉钉 / Excel 导进来的批次、对照、冲突、回收站、切换快照。
    跟上面的导入账一样是「账」：系统按导入 / 同步 / 撤回 / 定冲突的流程写，人在设置页「企业版导入」里能做的
    只有那几个动作（改映射重新试跑、正式导入、整批撤回 / 恢复、定冲突、开关同步、切换），没有直接改某一格的入口。
    能直接改的话撤回和三方比对就不再可信。
  */
  /*
    企业版交接中（2026-10-26）：一行一笔离职 / 转让交接，是「账」。发起时整行写好，之后只有确认 / 撤回 / 拒收
    三个动作把状态从「待确认」推走（带状态条件，只成一次）。没有直接改某一格的入口：改了接手人或客户名单，
    确认时转走的就不是发起人当时定的那份。
  */
  EntHandover: {
    kind: "离职还是转让，发起时定",
    fromUserId: "从谁那里交出去，发起时定",
    toUserId: "交给谁，发起时定；申请移交的发起人、离职交接的发起人或总管理可以改接手人（改接手人），别的要换人就撤回再发起一笔",
    byUserId: "谁发起的，发起时打上",
    way: "离职交接管哪些：老行 = 转交 / 公海，11-13 起 = 客户 / 项目 / 全部，发起时定，确认时照它转",
    customerIds: "转让时这一笔包含哪些客户，发起时定；确认时只转此刻还归原负责人的",
    projectIds: "离职交接单条交项目时这一笔是哪个项目，发起时定；确认时只转此刻还归离职那位、没进公海、没结局的",
    counts: "发起时清点的个数，给接手人看，不改",
    status: "待确认 → 已确认 / 已撤回 / 已拒收，只有确认、撤回、拒收三个动作能改",
    doneAt: "了结那一刻，系统打上",
    doneById: "谁了结的，系统打上",
    reviewerId: "由谁审核，发起时按直属上级算好，审过后是实际审核的人，系统打上",
    reviewedAt: "审核那一刻，系统打上",
    reason: "转让原因，发起时从字典「转让原因」里选（可不选），存当时的叫法，不改",
    keepInTeam: "原负责人留在项目组，发起时勾的（默认不勾），确认时照它办，不改",
    lineConfirm: "跨业务线转让确认过的线，服务端按发起那一刻算的记（发起侧还没接写入，空 = 没确认过）；确认交接、改接手人时只拿来核，任何入口不能改",
  },
  /*
    转让异议（2026-11-27，12-22 第 2 阶段，迁移 20261203210000-ent-transfer-objection）：一行 = 一位受影响的人对一次转让里一个对象的异议权，是「账」。
    转让做成时系统记一行「可提」，本人在 /objections 提交一次（带「可提」条件，只成一次），之后只有裁定动作（B 段）推状态。没有直接改某一格的入口。
  */
  EntTransferObjection: {
    ownerLogId: "哪次转让（换负责人记录），转让时定；项目合并类为空",
    mergeId: "哪次项目合并（跨负责人并的合并记录），项目合并类异议才有，只建结构、流程另做",
    customerId: "哪位客户，转让时定",
    projectId: "哪个项目（项目异议才有），转让时定",
    kind: "项目 / 客户 / 项目合并，转让或合并时定",
    targetKey: "唯一键：项目 id 或 customer，转让时定",
    targetName: "对象名（转让当时的叫法），转让时定",
    objectorUserId: "谁有权提，转让时定",
    operatorUserId: "让这次转让生效的人，转让时定；裁定人按他算",
    toOwnerId: "转让当时的新负责人，转让时定",
    status: "可提 → 待裁定 → 裁定结果，只有提异议、裁定两个动作能改",
    expiresAt: "转让那一刻 + 30 天，转让时定",
    reason: "异议理由，提交时写一次",
    submittedAt: "提交那一刻，系统打上",
    judgeIds: "裁定人们，提交时按「让变动生效那位的上一级」算好",
    judgeRole: "裁定人是哪一级（条线总管理 / 系统管理员），提交时定",
    judgeNote: "裁定说明（B 段），裁定时写",
    judgedAt: "裁定那一刻（B 段），系统打上",
    judgedById: "谁裁定的（B 段），系统打上",
  },
  /*
    企业版点数账本（P2-L1 阶段 2，迁移 20261205150000-ent-credit）：「账」，只能走 lib/biz-core/credit.ts 的入账 / 冻结 / 结算 / 退回，没有直接改某一格的入口。
  */
  EntCreditAccount: {
    balance: "企业池余额，只有入账、冻结、结算、退回四个动作用条件 UPDATE 改",
  },
  EntCreditGrant: {
    accountId: "入账到哪个池，入账时定",
    points: "入账点数（正整数），入账时定",
    source: "月额 / 充值码 / 调整 / 透支清零，入账时定",
    note: "入账备注，入账时写",
    operatorId: "谁入的账，入账时打上",
  },
  EntCreditHold: {
    accountId: "冻结哪个池，冻结时定",
    entry: "哪个 AI 入口，冻结时定",
    userId: "谁调用的，冻结时定",
    points: "冻结点数，冻结时定",
    status: "冻结中 → 已结算 / 已退回，只有结算、退回两个动作能改（带「冻结中」条件，只成一次）",
    ledgerOnly: "冻结时是不是只记账模式，冻结时定",
    requestKey: "幂等键（可空、唯一），冻结时由调用方带，之后不改",
    closedAt: "结算 / 退回那一刻，系统打上",
  },
  EntCreditSettle: {
    holdId: "结算的是哪笔冻结，结算时定（唯一）",
    entry: "AI 入口，随冻结抄来",
    userId: "用户，随冻结抄来",
    points: "实耗点数，结算时定",
    frozen: "结算当时的冻结额，随冻结抄来",
    tokensIn: "输入 token，结算时按回包 usage 写（T-0208）；拿不到留空、不估算",
    tokensOut: "输出 token，同上",
    tokens: "合计 token，同上；这次有任何一次调用没带 usage 就留空",
    model: "模型名（多个逗号分隔），结算时按本次调用写",
  },
  EntCreditRefund: {
    holdId: "退回的是哪笔冻结，退回时定（唯一）",
    entry: "AI 入口，随冻结抄来",
    userId: "用户，随冻结抄来",
    points: "退回点数（= 冻结额），随冻结抄来",
    reason: "失败原因，退回时写",
  },
  EntCreditCode: {
    codeHash: "充值码的 sha256（不存明文），签发时由我方脚本写，之后不改",
    points: "兑换后入账的点数，签发时定",
    expiresAt: "有效期，签发时定",
    status: "未用 → 已用 / 作废；兑换时条件 UPDATE（带「未用」条件，只成一次），作废由我方处理",
    usedBy: "谁兑换的，兑换时打上",
    usedAt: "兑换那一刻，系统打上",
  },
  EntAiCardTrace: {
    userId: "出卡给谁，出卡时系统打上",
    cardNo: "卡号，出卡时系统发",
    kind: "卡的种类，出卡时定，之后不改",
    card: "出卡原样，出卡时系统存，之后不改",
    result: "空 / 确认 / 忽略，人点确认或忽略时系统记",
    changed: "确认时系统比出人改了哪几格",
    confirmMode: "确认那一刻系统记是人点的还是自动确认的",
    systemFilled: "确认时系统比出建客户卡系统补了哪几格",
    at: "出卡时刻，系统打上",
    decidedAt: "确认或忽略那一刻，系统打上",
  },
  EntAiCardOnce: {
    userId: "确认这张卡的人，写成那一刻打上",
    key: "卡号（对话键 + 卡片编号），同上",
    result: "写到哪条记录，同上；整张卡走完后补记撤销凭据",
    at: "写成时刻；撤销成功整行删",
  },
  EntTenure: {
    userId: "哪位成员，停用 / 恢复 / 改入职日期时系统写",
    startAt: "这段从哪天在职，恢复确认框（默认当天）或成员资料里填；空 = 没填",
    endAt: "停用那一刻，系统打上",
    byUserId: "办停用 / 恢复、改日期的人，当前登录账号",
  },
  EntAiHit: {
    key: "频控键（用户 / 网关账号），放行时打上",
    at: "放行时刻（毫秒），放行时打上；只增不改，过窗口的行由下一次放行顺手清",
  },
  EntImportBatch: {
    source: "从哪来（excel / feishu / dingtalk），建批时定",
    kind: "首次 / 同步 / 定冲突，建批时定",
    status: "流程状态：试跑、写入、撤回、恢复各一步一步推进，只有这几个动作能改它",
    userId: "谁做的，建批时打上",
    report: "试跑报告，试跑和「改映射重新试跑」时整份重算",
    raw: "上传的表读出来的样子，建批时存；重新试跑从这里取，不给改",
    mapping: "人在报告上认过的映射，「改映射重新试跑」时整份重算，不单格改",
    plan: "清洗后的待写记录，跟着报告一起算，正式导入照它写——改了就和人看过的报告对不上",
    cursor: "正式导入 / 撤回写到第几条，续写用，系统推进",
    total: "这一批几条，试跑时算",
    created: "建了几条，写入时累加",
    updated: "更新了几条，同上",
    skipped: "没变跳过几条，同上",
    conflicts: "记了几笔冲突，同上",
    failed: "没写进去几条，同上",
    note: "写不进去的明细，写入时记",
    finishedAt: "写完那一刻",
    revertedAt: "整批撤回时打上，恢复时清掉",
    revertNote: "最近一次撤回 / 恢复的账（删掉、还原、留下几条），系统写",
  },
  EntImportRow: {
    batchId: "属于哪一批，写入时定",
    entity: "落到哪类记录，写入时定",
    externalId: "原系统 ID，写入时定",
    targetId: "落到我们这边哪条，写入时定",
    kind: "新建还是更新，撤回按它决定删还是还原",
    before: "更新之前那几格。**不给改**：撤回照着它还原，能改就等于能让撤回写任意值",
    written: "写进去的值，撤回时比对有没有人动过",
    refBefore: "写之前的对照行，撤回时退回去",
    undo: "整批撤回时这一行怎么处理的，撤回 / 恢复时系统写",
  },
  EntExternalRef: {
    source: "从哪来，第一次写入时定",
    entity: "哪类记录，同上",
    externalId: "原系统 ID，同上——同步按 来源 + 原系统 ID 认人，改了就认错",
    targetId: "对到我们这边哪条，写入时定",
    fingerprint: "原系统记录的指纹，每次写入时算，没变就跳过",
    written: "上次我们写进去的值，三方比对用，写入时更新",
    raw: "原系统最后一次给的原始记录，留档和切换快照用",
    batchId: "最近写它的是哪一批",
  },
  EntConflict: {
    source: "同步时记下，照原系统来的那条",
    entity: "同上",
    externalId: "同上",
    targetId: "同上",
    batchId: "哪一批同步记下的",
    fields: "三方的值（原系统 / 我们 / 上次），记下时定",
    incoming: "原系统这次给的整条，采用原系统时照它写",
    localDeleted: "记下时我们这边那条已经删了，系统判断",
    status: "人在冲突页点「采用原系统 / 保留我们」改；撤回、过时由系统改",
    resolvedById: "谁定的，定的时候打上",
    resolvedAt: "什么时候定的，同上",
    resolveBatchId: "定它的那一批，整批撤回时据此退回待定",
  },
  EntTrash: {
    batchId: "哪一批撤回时删的",
    entity: "哪类记录",
    targetId: "删掉的是哪条",
    data: "删之前的整条记录，恢复时照它建回；不给改",
    ref: "撤回时的对照行，恢复时照它建回",
    rowId: "对应哪一行导入账",
    restoredAt: "恢复时打上",
  },
  EntSnapshot: {
    source: "切换的是哪个来源，切换时定",
    userId: "谁点的切换",
    count: "快照里几条对照",
    data: "切换那一刻的全部对照和原始记录，留档，不给改",
  },
  // 企业版联系方式子表（2026-10-26）：建档时照客户 / 联系人上的号系统写；10-29 起联系人表单能改联系人的号（见 可写）
  ContactMethod: {
    customerId: "哪位客户，建档时系统写",
    contactId: "哪位联系人的号；客户本身的号为空，建档时系统写",
    numberKey: "查重用的规整值，从号算出来",
    formatStatus: "格式校验结果，系统判",
    region: "号码归属地，从离线号段库算出来",
  },
  /*
    商机的附件（2026-10-22 D-24，lib/biz-core/attachments.ts）：文件存进去以后不再改，要换就是删了再传。
    传的时候 POST /api/attachments 落一整行，之后只能 DELETE，没有改的入口
  */
  Attachment: {
    contractId: "合同附件挂在哪份合同上，传的时候定（T-1056）", contractVersion: "那份合同的第几版，传的时候系统数（T-1056）", contractChangeId: "签好件挂在哪条合同变更上，传的时候定（T-1056）", priceLogId: "同意截图挂在哪条低价记录上，传的时候定（T-1056）", settleId: "挂在哪个平台批次上，传的时候定（T-1056）", settleReceiptId: "到账凭证是那批的哪一次，传的时候定（T-1056）",
    opportunityId: "挂在哪个商机上，传的时候定",
    orderId: "老库里挂在订单上的那列；订单表 2026-10-29 删了（迁移 066），新传的不再写，列留着不删",
    leadId: "挂在哪条线索上（企业版名片建档 / 线索编辑框传的时候定），线索删了这列也不清",
    contactId: "挂在哪位联系人上（企业版传的时候定；线索转客户、并进老客户时补上）",
    projectId: "挂在哪个项目上（企业版项目详情页「附件」传的时候定，P11 迁移 086）",
    followUpId: "挂在哪条沟通记录上（企业版沟通弹窗传截图、录音时定，迁移 103），沟通删了这列也不清",
    paymentId: "回款凭证挂在哪笔回款上（金额第二刀 A 单加列，B 单的上传入口写）；回款删了这列不清",
    invoiceId: "发票附件挂在哪张发票上（同上）",
    returnedAt: "凭证被财务退回的时刻，退回时系统写（金额第二刀 E-1300②）", returnedById: "退回的人，当前登录账号", returnReason: "退回原因，退回时必填",
    name: "原文件名，传的时候定（去掉路径和 Windows 不认的字符）",
    mime: "文件类型，传的时候定。决定能不能在页面里显示，不给改",
    size: "文件字节数，存文件时量出来",
    width: "图片压完以后的宽，存文件时定",
    height: "图片压完以后的高，同上",
    sha256: "文件内容的指纹，存文件时算。团队版拿它去重和校验，改了就对不上",
    userId: "谁传的，落库时打上",
    tag: "联系人附件分类（名片 / 相册），传的时候按点的是哪一格定（企业版，迁移 074）",
  },
  // 企业版关联客户（2026-10-29）
  EntCustomerLink: {
    customerId: "一对客户里 id 小的那位，关联时按两边 id 排出来，不改",
    userId: "关联的那个人，当前登录账号",
  },
  // 企业版联系人挂多位客户（2026-10-29）
  ContactCustomer: {
    contactId: "挂的是哪位联系人，挂的时候定，不改（换人等于另挂一行）",
  },
  // 企业版项目关联客户 / 联系人（2026-10-29 P17）
  ProjectCustomer: { projectId: "关联到哪个项目，在项目页上加的时候定，不改" },
  ProjectContact: { projectId: "关联到哪个项目，在项目页上加的时候定，不改" },
  // 团队版项目模式 1a（2026-10-23）：系统打上的
  Project: {
    customerId: "建档向导里和客户一起建，不改（改了等于另一单生意）",
    creatorId: "实际建档的人，向导保存那一刻打上，不改",
    scheduledAssignAt: "新建时选「指定时间」分配那一刻定下（迁移 149）；到点前在项目详情「定时分配」那行改 / 取消（leads/schedule-actions.ts），到点执行、清了待分配、进回收站由后台清空（lib/enterprise/scheduled-assign.ts）",
    scheduledAssignTo: "同 scheduledAssignAt：指定分配的定时到点分给谁，新建时就是选的负责人，到点前能改（leads/schedule-actions.ts 改定时分配）",
    assignDir: "市场成员建档选自动分配时手动改的分配方向（迁移 152，审核 11-18 P0-1）：建档向导 / 客户页新增项目建的那一刻记下，不改；之后每次自动分配先认它（leads/assign-actions.ts 自动分给）",
    balanceSettledById: "勾尾款结清的那个人，系统打上",
    balanceSettledAt: "勾尾款结清的那一刻，系统打上",
    acceptancePassedById: "勾验收通过的那个人，系统打上",
    acceptancePassedAt: "勾验收通过的那一刻，系统打上",
    acceptanceDate: "验收日期（T-1157）：项目详情「验收通过」那一行改，只走 packs/finance/lib/board/accept-day.ts 改验收日期（权限同勾验收，留操作日志），不进编辑项目、导入、批量",
    invoiced: "已开票（12-15 第三批，迁移 176）：项目详情「项目资料」那一格勾 / 取消，只走 packs/finance/lib/invoiced.ts 勾已开票（系统管理员 + 可标已开票名单；取消限系统管理员、30 天内），不进编辑项目、导入、批量",
    amountPending: "金额待核（12-02，迁移 202，E-658 二）：项目详情金额旁「标为待核 / 取消待核」，只走 lib/project/amount-pending.ts 切换（系统管理员，写操作日志改前改后）；仍计入各合计、列头注「含待核 N 单」，不进编辑项目、导入、批量",
    brokerContactId: "居间费承接联系人（T-0499）：只走 lib/project/broker-contact.ts 的 存承接联系人（项目详情总览卡「居间费承接联系人」，财务管理开着才有；留操作日志），不进编辑项目、导入、批量、首页 AI",
    invoiceAmountOverride: "财务手改的可开票金额（E-628，迁移 203）：只走 packs/finance/lib/invoice-adjust.ts 改可开票金额（必填原因、留操作日志），不进编辑项目、导入、批量",
    invoicedById: "勾已开票的那个人，系统打上；取消时清空",
    settleAmount: "结算金额（1212A-67A，金额第一刀）：订单阶段由财务另填，写入口在 C 单（lib/project/结算写入.ts，开着「财务管理」才许写）；A 单只建列，现在没有任何界面或脚本能写；不进编辑项目、导入、批量",
    settleCurrency: "结算币种：跟结算金额一起写（填的时候默认人民币），和合同币种各是各的；不进编辑项目、导入、批量",
    settleStatus: "结算状态（空 = 没填 / 待确认 / 已确认）：财务填 → 待确认，财务点确认 → 已确认，系统管理员可撤销确认；只走结算写入（C 单），不进编辑项目、导入、批量",
    settleSource: "结算数据来源（财务填 / 历史迁移）：写的那一刻系统打上，撤回脚本靠它认哪些是脚本写的",
    settleById: "最后一次填结算金额的人，系统打上",
    settleAt: "最后一次填结算金额的那一刻，系统打上",
    settleConfirmedById: "确认结算的人，系统打上；撤销确认时清空；历史迁移直接已确认的为空",
    settleConfirmedAt: "确认结算的那一刻，系统打上；撤销确认时清空",
    invoicedAmount: "已开票金额（1212A-67A，金额第一刀）：财务在系统里填，币种跟合同币种（和居间费同一做法）；写入口在 D / C 单，开着「财务管理」才许写，不进编辑项目、导入、批量",
    invoicedAt: "勾已开票的那一刻，系统打上；取消时清空（30 天撤回期按它算）",
    legacyAt: "历史留存标记（T-0219，迁移 20261222090000）：只由一次性打标脚本写入，界面、导入、接口都不写；带标记的项目能走免必填划转（lib/enterprise/legacy-transfer.ts 只读它）",
    commissionOfflineSettledAt: "提成已线下结清的标记时刻（迁移 196，E-564）：项目详情提成卡上系统管理员标 / 撤销，只走 packs/finance/lib/commission-offline.ts，不进编辑项目、导入、批量；撤销时清空",
    commissionOfflinePendingAt: "提成「待判定」标记时刻（迁移 200，E-566）：存量脚本 --mode pending 打；结清时销售管理 / 系统管理员在提成卡上选线下 / 系统算，只走 packs/finance/lib/commission-offline.ts，不进编辑项目、导入、批量；选完清空",
    commissionOfflineSettledById: "标「提成已线下结清」的那个人，系统打上；撤销时清空",
    closedAt: "有结局的那一刻，系统打上；回到进行中清掉",
    pooledAt: "放回公海的那一刻，系统打上；有人领取或老板重新指派时清掉",
    nextStepAt: "记沟通时填的下一步时间，跟着最近一条沟通写；企业版超时回收用",
    nextStepText: "记沟通时填的下一步做什么，跟 nextStepAt 一起写、一起清",
    deletedAt: "企业版删除时打上（进回收站），恢复时清掉；30 天后连行真删，不给改（lib/enterprise/soft-delete.ts）",
    bizLine: "新建线索 / 项目时必选的业务线（内贸 / 外贸 / 暂不分配），建的那一刻记下，自动分配按它分线，之后不改（11-01 清单 A1，迁移 106，lib/biz-core/assign-line.ts）",
    awaitAssignAt: "建好没分出去（暂不分配、自动分配没人可分 / 业务线是「暂不分配」）那一刻系统打上；有人分出去时清掉（lib/enterprise/await-assign.ts）",
  },
  ProjectMember: { projectId: "哪个项目的组员，加人时定", userId: "哪位成员，加人时定；换人 = 删了再加", invitedById: "谁拉进来的，加人时打上" },
  ProjectRole: { sort: "加角色时排到最后，系统写；不做拖动排序" },
  ProjectExceptionCategory: { sort: "加类别时排到最后，系统写；不做拖动排序" },
  EntDictItem: { kind: "加选项时就定了是哪一类，不改", sort: "加选项时排到最后，系统写；不做拖动排序" },
  ProjectNodeLog: {
    projectId: "哪个项目，改节点时系统写", userId: "谁改的，系统写", at: "改的那一刻，系统写",
    fromPhase: "改之前的阶段，系统写", fromNode: "改之前的节点，系统写", fromResult: "改之前的结局，系统写",
    toPhase: "改之后的阶段，系统写", toNode: "改之后的节点，系统写", toResult: "改之后的结局，系统写",
    reason: "进异常状态时填的备注（可空），跟着那一次改节点写；只增不改",
    categoryId: "进异常状态时选的类别，跟着那一次改节点写；只增不改",
    kind: "这一行是改节点、转让负责人、放回公海还是领取，系统写",
    fromOwnerId: "转让 / 放回公海 / 领取前的负责人，那一刻系统写；改节点的行留空",
    toOwnerId: "转让 / 领取后的负责人，那一刻系统写；放回公海和改节点的行留空",
    prevCustStatus: "pool-claim 行：出线索公海前客户存的状态，领 / 分那一下系统记，撤销时原样还回（迁移 170，cust-status-undo.ts）；别的行留空",
    sysKind: "系统写的痕的种类（离职交接转的系统打上，权限认它）；人写的转让和别的行留空",
  },
  FollowUpProject: {
    followUpId: "哪条沟通记录，记的时候定", projectId: "挂在哪个项目，记的时候定", node: "记这条时项目在哪个节点，系统打上",
    withProjectCreate: "是不是建这个项目同一次操作带出的首条沟通，建项目的那几条路挂上时系统写、之后不改（迁移 166，三态额度重置用）",
  },
  CustomerCreator: { customerId: "哪位客户，一位一行", userId: "实际建档的人，向导保存那一刻打上，不改", at: "建档那一刻，系统打上" },
  EntBlocker: {
    code: "BLK + 日期 + 当天流水，发布时系统生成，不改", projectId: "从哪个项目的沟通发布，发布时定",
    followUpId: "从哪条沟通发布，发布时定", customerId: "发布那一刻项目的客户，系统照抄", contactId: "发布那一刻项目的联系人，系统照抄",
    phase: "发布那一刻项目的阶段，系统照抄", dueAt: "发布时间 + 解决时限，系统算",
    status: "待接受 / 处理中 / 已解决，按有没有人认领、认领人是不是都完成了系统写（11-01）",
    creatorId: "发布的人，当前登录账号", resolvedAt: "最后一位认领人点「我已完成」的那一刻，系统写",
    obstacle: "老的阻碍主体；11-01 起系统写第一个阻碍原因名，给老报表用",
    dueDays: "11-01 起不设解决时限，系统按类型默认值照写，界面不显示",
    assigneeId: "11-01 起不指认、不转让，改版时搬进认领表后清空，不再写",
    progress: "11-01 起不再改进度（各认领人的备注记在认领表），老数据留着只读",
  },
  EntBlockerClaim: {
    blockerId: "认领的哪个卡点，系统写", userId: "认领的人，当前登录账号；离职交接 / 项目换人时系统挪给接手的人",
    done: "点「我已完成」时系统写，不能撤回", doneAt: "点「我已完成」的那一刻，系统写",
  },
  EntBlockerReason: {
    sort: "新加的排在最后，系统写", mergedIntoId: "合并到哪个原因，合并时系统写", createdById: "新加原因的人，当前登录账号",
  },
  EntBlockerReasonLink: { blockerId: "哪个卡点，发布时系统写", reasonId: "挂的哪个原因，发布时按选的原因写；合并时系统改挂" },
  EntBlockerLog: {
    blockerId: "哪个卡点，系统写", userId: "谁做的，当前登录账号", at: "那一刻，系统写", action: "发布 / 认领 / 我已完成 / 解决 / 离职交接 / 项目换人接手（老数据还有指认、接受、转让、返回、改进度），系统写",
    fromUserId: "交出去的人，系统写", toUserId: "接过来的人，系统写", note: "返回看板的理由、解决结果等，跟着那一步写；只增不改",
  },
  EntFollowUpMeta: { followUpId: "哪条沟通，记的时候定", projectId: "挂在哪个项目，记的时候定", code: "FUL + 日期 + 当天流水，记的时候系统生成" },
  EntProjectPayment: {
    projectId: "记在哪个项目的回款卡上，记的时候定", userId: "记这笔的人，当前登录账号",
    fxRate: "汇率，按款到日取（lib/fx）或财务人工改，系统写（金额第二刀 A 单加列，B / C 单接入口）", fxRateDay: "实际取到汇率的那一天，系统写", fxSource: "汇率来源，系统写",
    fxManual: "汇率是不是人工改过，改的时候系统写", fxManualReason: "人工改汇率的原因，改的时候必填",
    confirmedById: "财务确认人，确认时当前登录账号", confirmedAt: "财务确认那一刻，系统写",
    receiptNo: "回单流水号，登记回款时填（财务板块，T-1056）", payerName: "实际付款方名字，登记回款时填（T-1056）", backfill: "历史补录标记，补老单时写（T-1056）", part: "老单这笔收新加的还是原来的，登记时选（T-1056）", splitFromId: "拆成两笔时从哪笔拆的，系统写（T-1056）", offsetAmount: "多收的钱财务选转抵原来的那份时系统写，撤销确认时清（T-1074）", bankFee: "银行扣的手续费，确认后财务在回款行上记，撤销确认时清（T-1638）",
    noProofKind: "没凭证确认时财务选的（现金 / 凭证后补），确认时写，撤销确认时清（金额第二刀 E-1300④）",
  },
  // 财务板块底座（T-1056）：先只有表，写入口在后面各单；接上可手填的入口时把那几列挪进「可写」
  EntProjectFinance: { compareRates: "比价用汇率，财务填，只用来和参考底价比，改一次在 EntPriceLog 留一行", settleSnapshot: "换币种结算那一刻各段和退款单的原样，撤销结算照它恢复，系统写", orderAmount: "订单金额，平台单和没合同的小单填，当应收", orderCurrency: "订单金额的币种", projectId: "挂哪个，建的时候定", suggestedPrice: "建议成交价、币种；null = 没填。这里是现值，每次改动和定价人点头都在 EntPriceLog 留一行", suggestedCurrency: "建议成交价、币种；null = 没填。这里是现值，每次改动和定价人点头都在 EntPriceLog 留一行", quotedBy: "谁报的价（人填的文字，不一定有账号）", priceById: "做这一步的人，当前登录账号", priceAt: "那一刻，系统写", platformOrder: "平台单标记（负责人标、财务能取消），最后动它的人和时刻", platformById: "做这一步的人，当前登录账号", platformAt: "那一刻，系统写", invoiceWish: "开票状态：要票 | 不要票 | 还没定；最后动它的人和时刻", invoiceWishById: "做这一步的人，当前登录账号", invoiceWishAt: "那一刻，系统写", noDeposit: "合同里没有定金（负责人选）：不再要定金金额", orderConfirmById: "做这一步的人，当前登录账号", orderConfirmAt: "那一刻，系统写", actualSettledById: "做这一步的人，当前登录账号", actualSettledAt: "那一刻，系统写", actualSettledNote: "财务点「按实际到账结清」：谁、什么时候、说明；null = 没点", salesOrderNo: "销售订单号，选填", expectedShipAt: "预计发货时间（负责人提前填，提前两天提醒生产和发运）", preShipped: "开通前已发货，老单标", preShippedDay: "开通前大概哪天发的，标的时候填", preShippedById: "做这一步的人，当前登录账号", preShippedAt: "那一刻，系统写", preShippedBackById: "做这一步的人，当前登录账号", preShippedBackAt: "那一刻，系统写", preShippedBackReason: "财务退回开通前已发货的原因", cancelStatus: "取消金额：待核 | 已核", cancelKeepAmount: "取消后约定不退的金额，财务填", cancelKeepCurrency: "留下金额的币种", cancelById: "做这一步的人，当前登录账号", cancelAt: "那一刻，系统写" },
  EntPriceLog: { projectId: "挂哪个，建的时候定", kind: "改价 | 低价", moment: "低价在哪一步录的：填预计金额 | 签合同", price: "那一刻的建议成交价、币种、谁报的", currency: "那一刻的建议成交价、币种、谁报的", quotedBy: "那一刻的建议成交价、币种、谁报的", reason: "低于建议价的原因，录的时候必填", dealAmount: "点头时拿来比的成交金额", byUserId: "发起的人，当前登录账号" },
  EntRefund: { contractChangeId: "跟着哪次合同变更退的，发起时定", projectId: "挂哪个，建的时候定", kind: "减合同 | 取消订单 | 退多付", paymentId: "挂哪个，建的时候定", amount: "退哪笔到账、减哪份合同；都可空、不建外键", currency: "退哪笔到账、减哪份合同；都可空、不建外键", reason: "退哪笔到账、减哪份合同；都可空、不建外键", status: "待确认 | 已确认 | 已退回 | 已撤回", byUserId: "发起的人，当前登录账号", confirmedById: "做这一步的人，当前登录账号", confirmedAt: "那一刻，系统写", returnReason: "财务确认 / 退回：谁、什么时候、退回原因", refundedAt: "实际退出去的那天、回单流水号", receiptNo: "实际退出去的那天、回单流水号" },
  EntContractChange: { projectId: "挂哪个，建的时候定", contractId: "挂哪个，建的时候定", kind: "改金额 | 作废 | 补充协议", status: "待审 | 已同意 | 待重审（签回金额和审过的不同）| 已拒绝 | 已生效 | 已撤回", oldAmount: "发起那一刻合同的金额、币种（补充协议为空）；生效前要再比一次，变了不能生效", oldCurrency: "发起那一刻合同的金额、币种（补充协议为空）；生效前要再比一次，变了不能生效", newAmount: "改金额 = 改后的金额；补充协议 = 增减额（可负、不为 0）；作废 = 空", newCurrency: "改金额 = 改后的金额；补充协议 = 增减额（可负、不为 0）；作废 = 空", contractNo: "补充协议的合同号，可空", reason: "发起原因，必填", byUserId: "发起的人，当前登录账号", reviewedById: "做这一步的人，当前登录账号", reviewedAt: "那一刻，系统写", reviewNote: "财务（或系统管理员）审：谁、什么时候、意见（拒绝必填）", signedAmount: "签回那份上的金额、币种：和 newAmount 不同 = 转待重审，财务再同意才按它生效", signedCurrency: "签回那份上的金额、币种：和 newAmount 不同 = 转待重审，财务再同意才按它生效", askedAmount: "转待重审时存下的原申请数，系统写", askedCurrency: "转待重审时存下的原申请数，系统写", effectiveById: "做这一步的人，当前登录账号", effectiveAt: "那一刻，系统写", withdrawnById: "做这一步的人，当前登录账号", withdrawnAt: "那一刻，系统写" },
  EntPaymentStage: { projectId: "挂哪个，建的时候定", part: "收的是原来的还是新加的：补录老单时写原来的，调平新加金额时系统写新加的，空着当原来的", contractId: "挂哪个，建的时候定", sort: "第几段，从 1 起", name: "第几段，从 1 起", percent: "比例（百分数，30 = 30%）、金额至少有一个", amount: "比例（百分数，30 = 30%）、金额至少有一个", currency: "比例（百分数，30 = 30%）、金额至少有一个", triggerEvent: "触发事件：签约 | 发货 | 验收 | 开票 | 指定日期 | 其他", days: "事件后多少天；工作日 | 自然日", dayKind: "事件后多少天；工作日 | 自然日", shipBatch: "发货 / 签收起算时按第几批，空着按最后一批（T-1637）", eventAt: "那一刻，系统写", dueAt: "事件发生的时刻、算出（或手填）的应收日；null = 还没到", dueManual: "应收日是人手填的：事件再变不重算", retention: "是不是质保金", beforeShip: "约定发货前要收的段（款齐只看它）：负责人认付款阶段时勾、财务可改，写入口在后面的单", source: "识别 | 手填；识别时留合同上的原文", sourceText: "识别 | 手填；识别时留合同上的原文", createdById: "做这一步的人，当前登录账号", updatedById: "做这一步的人，当前登录账号", delayedFrom: "延期改应收日：原来那天、原因（必填）", delayReason: "延期改应收日：原来那天、原因（必填）", backfill: "历史补录：打开前的老单补的", voidedAt: "那一刻，系统写", baseAmount: "录的时候的金额，应收变了从它重算，系统写（T-1056）", preCutAmount: "减款前这一段是多少，减款撤掉后照它原样还，系统写（T-1112）" },
  EntPaymentAlloc: { projectId: "挂哪个，建的时候定", paymentId: "挂哪个，建的时候定", stageId: "挂哪个，建的时候定", amount: "币种同这笔回款", manual: "财务手改过：自动冲抵不再动这笔回款", updatedById: "做这一步的人，当前登录账号" },
  EntInvoiceRequest: { projectId: "挂哪个，建的时候定", payerName: "付款方，提申请时填", title: "抬头、税号、开票资料（地址电话、开户行账号，自由文字）", taxNo: "抬头、税号、开票资料（地址电话、开户行账号，自由文字）", billingInfo: "抬头、税号、开票资料（地址电话、开户行账号，自由文字）", invoiceKind: "普票 | 专票；税点百分数", taxRate: "普票 | 专票；税点百分数", amount: "普票 | 专票；税点百分数", currency: "普票 | 专票；税点百分数", note: "普票 | 专票；税点百分数", status: "待开 | 已开 | 已退回 | 已撤回", byUserId: "发起的人，当前登录账号", handledById: "做这一步的人，当前登录账号", handledAt: "那一刻，系统写", returnReason: "处理的财务、时刻、退回原因", invoiceId: "挂哪个，建的时候定" },
  EntCustomerBilling: { customerId: "挂哪个，建的时候定", kind: "抬头 | 付款方", name: "抬头 | 付款方", taxNo: "下面四列只有抬头用：上一次的税号、开票资料、票种、税点", billingInfo: "下面四列只有抬头用：上一次的税号、开票资料、票种、税点", invoiceKind: "下面四列只有抬头用：上一次的税号、开票资料、票种、税点", taxRate: "下面四列只有抬头用：上一次的税号、开票资料、票种、税点", createdById: "做这一步的人，当前登录账号", lastUsedAt: "那一刻，系统写" },
  EntPlatformSettle: { invoicedAmount: "这一批开了多少票，财务填", openingBalance: "期初差额，第一批由财务选少付 / 多付再填正数", discountConfirmedById: "做这一步的人，当前登录账号", discountConfirmedAt: "那一刻，系统写", platform: "平台名，人填", batchNo: "平台上的结算单号，可空", currency: "这一批的币种，建的时候定", discountAmount: "优惠 / 平台扣款，单列一行；≥ 0", discountNote: "优惠 / 平台扣款，单列一行；≥ 0", note: "优惠 / 平台扣款，单列一行；≥ 0", status: "待核 | 已结清 | 已作废", createdById: "做这一步的人，当前登录账号", settledById: "做这一步的人，当前登录账号", settledAt: "那一刻，系统写", voidedById: "做这一步的人，当前登录账号", voidedAt: "那一刻，系统写", voidReason: "财务点「按实际到账结清」" },
  EntPlatformSettleItem: { settleId: "挂哪个，建的时候定", projectId: "挂哪个，建的时候定", orderAmount: "进批次那一刻的订单金额；币种同批次", returnAmount: "部分退货的金额，负责人或财务填", returnById: "做这一步的人，当前登录账号", returnConfirmedById: "做这一步的人，当前登录账号", returnConfirmedAt: "那一刻，系统写" },
  EntPlatformReceipt: { settleId: "挂哪个，建的时候定", amount: "这一次到了多少，登记时填", currency: "同批次的币种", paidAt: "到账那天，登记时填", receiptNo: "回单流水号，查重用", note: "说明，可空", createdById: "做这一步的人，当前登录账号", confirmedById: "做这一步的人，当前登录账号", confirmedAt: "那一刻，系统写", voidedById: "做这一步的人，当前登录账号", voidedAt: "那一刻，系统写", voidReason: "登错作废的原因" },
  EntShipment: { afterClose: "交付以后才提的补发，提申请时系统记", returnedAt: "客户退回那一刻，记退回时系统写、去掉退回时清空", returnedById: "谁记的退回，当前登录账号", returnReason: "退回原因，发货卡点「客户退回」时填", adminAsked: "请系统管理员代办，点的时候写", adminAskedById: "谁点的，当前登录账号", adminAskedAt: "那一刻，系统写", adminDoneById: "代办的系统管理员，当前登录账号", projectId: "挂哪个，建的时候定", seq: "这个项目的第几批，从 1 起", content: "这一批发什么，自由文字", status: "待备货 | 已备好 | 待放行 | 已放行 | 不同意 | 已安排 | 已发货 | 已签收 | 已取消", readyById: "做这一步的人，当前登录账号", readyAt: "那一刻，系统写", requestedById: "做这一步的人，当前登录账号", requestedAt: "那一刻，系统写", expectedAt: "② 负责人点「需要发货」：期望时间、自提 | 叫车", method: "② 负责人点「需要发货」：期望时间、自提 | 叫车", address: "② 负责人点「需要发货」：期望时间、自提 | 叫车", receiverName: "收货人，负责人申请时填", receiverPhone: "收货电话，负责人申请时填", verdict: "③ 财务结论：同意 | 先发 | 不同意（先发 = 款没到同意先发，不同意要写原因）", verdictById: "做这一步的人，当前登录账号", verdictAt: "那一刻，系统写", verdictReason: "③ 财务结论：同意 | 先发 | 不同意（先发 = 款没到同意先发，不同意要写原因）", owedAmount: "先发时写：欠多少、约定付款日、谁追", owedCurrency: "先发时写：欠多少、约定付款日、谁追", promisedPayAt: "先发时写：欠多少、约定付款日、谁追", chasedById: "做这一步的人，当前登录账号", arrangedById: "做这一步的人，当前登录账号", arrangedAt: "那一刻，系统写", pickupAt: "④ 发运叫好车 / 自提告诉生产：几点到、车辆说明、谁安排的", arrangeNote: "④ 发运叫好车 / 自提告诉生产：几点到、车辆说明、谁安排的", trackingNo: "物流单号；自提免填", withdrawnById: "做这一步的人，当前登录账号", withdrawnAt: "那一刻，系统写", withdrawReason: "出车前撤回：最近一次谁、什么时候、原因", shippedById: "做这一步的人，当前登录账号", shippedAt: "那一刻，系统写", signedById: "做这一步的人，当前登录账号", signedAt: "那一刻，系统写", cancelledById: "做这一步的人，当前登录账号", cancelledAt: "那一刻，系统写", cancelReason: "签收由负责人点", createdById: "做这一步的人，当前登录账号" },
  EntProjectContract: {
    projectId: "挂哪个项目，建的时候定", contractNo: "合同号，建的时候填（可空）", kind: "主合同 / 补充协议，建的时候选", amount: "金额，补充协议可正可负，建的时候填",
    currency: "币种，建的时候选", status: "生效 / 作废，作废时系统改", createdById: "谁建的，当前登录账号", voidedAt: "作废那一刻，系统写", voidedById: "谁作废的，当前登录账号",
  },
  EntProjectInvoice: {
    projectId: "挂哪个项目，建的时候定", amount: "发票金额，可空（录不录金额待业务方定）", currency: "币种，建的时候选", invoiceDate: "开票日，建的时候填",
    confirmedById: "财务确认人，确认时当前登录账号", confirmedAt: "财务确认那一刻，系统写", createdById: "谁建的，当前登录账号",
    voidedAt: "作废那一刻，系统写（软作废，行和附件留着）", voidedById: "谁作废的，当前登录账号", voidReason: "作废原因，作废时必填",
    invoiceNo: "发票号码，录 / 改发票时必填（规整后存）", orderCount: "这张票含几个订单，第一次录这个号码时声明，后面的订单抄首张", invoiceTotal: "整张票金额，同上声明、同上抄", noHead: "这个号码的首张标记，系统写（首张作废时系统提下一张）", invoiceKind: "票种，从开票申请抄（T-1056）", taxRate: "税点，从开票申请抄（T-1056）",
  },
  EntProjectFx: { projectId: "挂哪个项目，进订单时系统定", currency: "币种，进订单时按合同 / 结算币种系统写", rate: "汇率，自动取到或财务录", day: "进订单那天，系统写", rateDay: "实际取到的那天，系统写", source: "来源 auto / manual，系统写", manualReason: "手录 / 覆盖时填的原因，录汇率或填结算时写", confirmedById: "财务确认人，录汇率时当前登录账号", confirmedAt: "财务确认那一刻，系统写（撤销结算确认时清）" },
  EntFxRate: { currency: "币种，取汇率时系统写", day: "请求的那一天，系统写", rate: "汇率，系统写", rateDay: "实际取到的那一天，系统写", source: "来源，系统写" },
  CustomerOwnerLog: {
    customerId: "哪位客户，换负责人时系统写", userId: "谁换的，系统写", at: "换的那一刻，系统写",
    fromOwnerId: "换之前的负责人（历史负责人），系统写", toOwnerId: "换之后的负责人，系统写",
    kind: "改负责人、公海领取 / 分配还是成员停用，系统写",
    clockReset: "企业版三态：这次转让归不归零，夜扫 / 三态按钮第一次算到时系统写，之后不改（迁移 127）",
    reason: "直接转时转让框必填的原因（客户原话摘要），发起人填，转的那一刻写，之后不改（迁移 174）",
    lastFollowAt: "转的那一刻客户的最近一次跟进时间，系统取，取不到空（迁移 175）",
    repeatCount: "转的那一刻客户的重复咨询次数，系统取（迁移 176）",
  },
  // 企业版站内通知 + 飞书推送（2026-11-01，迁移 109）：lib/enterprise/notify.ts 系统写，用户只能点已读
  UserPref: {
    userId: "系统按会话记这项偏好是谁的（T-0289），不收编号",
    key: "哪一项偏好，点列勾选、筛选外露时由界面定，不给人填",
    value: "点列勾选、筛选外露时存（存我的偏好），不是业务字段，没有编辑框",
  },
  CustomerStar: {
    id: "自增编号", userId: "点星的人，按会话记（T-0553）", customerId: "点哪位客户的星", openMark: "点亮 / 点灭时系统写",
    onAt: "点亮时刻，系统写", offAt: "点灭时刻，系统写", oldRank: "老收藏迁移时带过来的次序",
  },
  EntNotice: {
    userId: "收通知的人，事件发生时系统定", kind: "来源（自动分配 / 分配 / 卡点 / 交接……），系统写",
    title: "通知标题，按事件系统拼", body: "通知正文，按事件系统拼", link: "点开去哪，按事件系统写",
    dedupeKey: "同一事件不重复发的键，系统生成", readAt: "铃铛里点已读 / 全部已读时系统写",
    feishuStatus: "推飞书的结果，系统写", feishuError: "没推 / 失败的原因，系统写", feishuAt: "推飞书的时刻，系统写",
  },
  // 企业版教练主题（2026-11-17，迁移 144）：packs/coach/lib/coach-topic-db.ts 系统写
  EntCoachTopic: {
    projectId: "发在哪个项目，发起时定", node: "发起那一刻项目在哪个节点，系统写", authorId: "填写人，当前登录账号（不能代别人发）",
    authorRole: "发起身份（销售教练 / 实线上级……），发起那一刻系统写，署名按它",
    status: "待回复 / 已回复 / 已关闭：负责人回复、发起人追问、关闭、项目进公海时系统改", closedById: "谁关的，当前登录账号；进公海自动关的留空",
    closedAt: "关闭的时刻，系统写", deletedAt: "系统管理员删除时系统写（只打记号）",
  },
  EntCoachReply: { topicId: "回在哪个主题下，系统定", userId: "回复人，当前登录账号" },
  // 老手点评（T-0664）：packs/coach/lib/coach-topic-db.ts 写；只增不改，改第二次是再加一行
  EntCoachNod: { replyId: "认可的是哪条回复，点「认可」时定", userId: "点认可的人，当前登录账号", at: "点认可的时刻，系统写" },
  EntCoachEdit: {
    replyId: "改的是哪条回复，点「改一句」时定", userId: "改的人，当前登录账号", sentence: "点的是第几句，按断句算",
    original: "那一句的原文，存时从回复正文里取，留着对照", at: "改的时刻，系统写",
  },
  // 打法（T-0670）：packs/coach/lib/playbook-db.ts 写；标题、情况、正文在「打法」页签里填
  EntPlaybook: {
    layer: "行业 / 教练，新建时定，之后不能换层", authorId: "教练层的作者，新建时当前登录账号；行业层空",
    liveVersion: "正在用第几版：审过、退回到某版时系统改", deletedAt: "只打删除记号，系统写",
  },
  EntPlaybookScore: {
    versionId: "给哪一版打的，打分时定", side: "把关人 / Claude，打分时选的边", byUserId: "打分（或代录）的人，当前登录账号", at: "打分时刻，系统写",
  },
  EntPlaybookVersion: {
    playbookId: "哪条打法的版本，系统定", no: "第几版，系统递增", editorId: "这一版最后改的人，当前登录账号",
    editorIds: "改过这一版的所有人，系统记；这些人都不能审", status: "草稿 / 待审 / 生效……：送审、撤回、审过、退回时系统改",
    submittedAt: "送审时刻，系统写", reviewerId: "审的人，当前登录账号", reviewedAt: "审的时刻，系统写",
  },
  // 企业版录音点评的录音（2026-11-22，迁移 162，录音点评 PR2）：lib/enterprise/recording/rec-db.ts 系统写，界面只传文件、点放弃
  EntCoachRecording: {
    projectId: "在哪个项目上开始的，开始时定", authorId: "录 / 传的人，当前登录账号（不能代别人）", status: "上传中 / 待提交 / 已放弃……：传完、放弃时系统改",
    sourceKind: "上传 / 网页录 / 飞书原生录，开始时按入口定", fileName: "传文件时浏览器给的原文件名，开始时记", mime: "浏览器报的类型，开始时记（只作参考）",
    format: "服务端按文件头认的格式，收第一片时系统写", bytes: "传文件开始时报的总字节数，传完系统核对", chunks: "收到几片，传完系统数",
    segCount: "几段，传完系统数", audioPath: "拼好的文件在数据目录下的相对路径，传完系统写", startedAt: "开始的时刻，系统写",
    endedAt: "传完的时刻，系统写", deletedAt: "放弃的时刻，系统写（文件当场删）",
  },
  // 企业版撞号台账（2026-11-10，迁移 115）：lib/enterprise/dupe-ledger.ts 系统写，用户只能点「申请挂靠」
  EntDupeHit: {
    userId: "查询人，当前登录账号", keyType: "撞的是哪种键（手机号 / 客户名……），查重时系统定", keyValue: "撞的值，查重时系统写",
    customerId: "撞到哪位客户，查重时系统定", ownerId: "那一刻的负责人，查重时系统写", sameGroup: "查询人在不在那位客户的项目组，系统算",
    action: "点「申请挂靠」时系统写", actionAt: "点的那一刻，系统写", result: "拦截 / 写进现有项目 / 同组提示，系统写",
    status: "申请挂靠后系统改成待处理，审批人批准 / 拒绝后系统改成已批准 / 已拒绝，待处理时客户进了公海系统改成客户已进公海", warnTier: "触发了第几档预警，系统写",
    approverId: "挂靠审批人，申请时系统定（客户现在的负责人），客户换负责人时跟着换（还没转过上级的），客户进公海时申请直接关，24 小时没处理系统转实线上级、没有上级转总管理，之后每 24 小时再往上一级到总管理为止（迁移 117，回填现有待处理行）",
    escalatedAt: "最近一次往上转审批人的时刻，系统写", decidedById: "点批准 / 拒绝的人，当前登录账号；客户进公海自动关的留空", decidedAt: "点批准 / 拒绝的时刻，或客户进公海自动关的时刻，系统写",
    repeatChoice: "撞号确认卡选「是 / 否」时系统写：确认重复咨询 / 填理由新建（E-850）", repeatReason: "选「否」时新建人写的「不是同一客户」理由（E-850，必填）",
    entry: "撞号是从哪个入口查出来的（建档向导 / 空），服务端写（E-850）",
    unbuilt: "出口 C 挑不到人 / 负责人到持有上限整笔没建时系统写的待补建记录（迁移 165，P-公海-15）：客户编号、渠道、对接人、沟通、没建原因、通知了谁、交的人和时间，不写客户名；同一人 10 分钟内再交追加成数组（读走 读未建线索，两种都认）；补建按钮之后做",
  },
  // 企业版扫库检测（2026-11-27，迁移 178，E-383）：lib/enterprise/scan-query.ts 系统写，没有哪一列是用户直接填的
  EntScanQuery: {
    userId: "查询人，当前登录账号", day: "查的那天（北京自然日），系统算", keyType: "号码 / 名字，查重入口定",
    keyHash: "键指纹（HMAC，不存原文），系统算", hit: "撞上别组同事负责的客户置真、只升不降，查重结果系统判",
  },
  EntScanTrigger: {
    day: "触发的那天，后续阶段凌晨扫系统写（第 1 阶段只建表）", userId: "被查的人，系统写", queries: "当天查询次数，系统数", hits: "当天撞上次数，系统数",
    notifiedTo: "通知发给谁，发通知时系统写", noticeAt: "发出的时刻，系统写",
  },
  // 企业版功能使用计数（2026-12-15，1215A-15）：lib/enterprise/use-count.ts 系统写，没有哪一列是用户直接填的
  EntUseCount: {
    userId: "用的人，当前登录账号（服务端认，不收客户端传的）", feature: "功能名，必须在登记表 use-count-registry.ts 里", day: "北京自然日，系统算", n: "当天用了几次，系统累加",
  },
  // 企业版客户终止凭证（2026-12-01，迁移 200，E-637）：上传接口和无效门槛系统写，没有哪一列是用户在表单里直接填的
  EntInvalidProof: {
    customerId: "凭证属于哪位客户，上传时系统取", projectId: "项目入口上传时的项目，系统取", attachmentId: "凭证文件的附件编号，上传时系统建",
    reason: "挂上时的无效原因，提交时系统写", createdById: "上传人，当前登录账号", usedAt: "挂到无效记录的时刻，提交时系统写",
  },
  // 企业版客户三态（2026-11-11，迁移 121–123）：三张表都由夜扫和三态按钮系统写，没有哪一列是用户直接填进表的
  // （继续持有的理由是点按钮时填的一句话，由动作连同次数、推后日一起写）
  EntCustomerClock: {
    customerId: "哪位客户，夜扫第一次算到他时系统建", state: "活跃 / 沉睡 / 待回收，夜扫按最近沟通、项目推进、换负责人算出来", enteredDay: "哪天进的这个状态，系统写",
    noticeCount: "本轮提醒了几次，发提醒时系统加、换状态清零", lastNoticeDay: "最近一次提醒是哪天，发提醒时系统写",
    holdCount: "继续持有累计用了几次，点「我还在跟 / 写理由继续持有」时系统加", holdDays: "继续持有合计顺延了几天，同上系统加",
    holdUntil: "推后到哪天，点继续持有时系统按组织规则的每次天数算", holdReason: "最后一次继续持有的理由，点按钮时连同次数一起由动作写，之后不能单独改",
    blocked: "到期被同事项目挡住的标记，夜扫写、裁决后系统清",
    dealDay: "成交成立日，夜扫首次判出「成交过」那天系统写，之后不改（迁移 124）",
    quotaResetDay: "额度上次重置日，有内容的沟通让继续持有额度回满时系统写（迁移 125）",
    progressDay: "项目推进底日，夜扫按算到的最近项目推进日系统写、只往后挪（迁移 131）",
    poolDueDay: "最早进公海日，待回收时写钟按完整事实系统算、列表读（迁移 133）",
  },
  // E-1021：起算往后挪几天，只由写入脚本（e1021-start-shift）系统写，界面不填
  EntCustomerStartShift: {
    customerId: "哪位客户，写入脚本按名单写", days: "往后挪几天（0 至 9），写入脚本按负责人均衡算出来写", basis: "依据编号和计划摘要，写入脚本写",
  },
  EntCustomerStateLog: {
    customerId: "哪位客户，系统写", fromState: "变更前的状态，系统写", toState: "变更后的状态，系统写", userId: "谁改的，当前登录账号；自动的留空",
    via: "自动 / 本人 / 上级代选 / 总管理裁决，按谁点的系统定", reason: "理由，随那次动作写入，留痕只加不改", at: "变更的那一刻，系统写", holdDays: "这次继续持有顺延了几天，点按钮时按组织规则的每次天数系统写（迁移 126）",
    fromOwnerId: "撤销转让 / 标待交接那一行的原负责人，系统写（迁移 128）", toOwnerId: "撤销转让那一行被撤的那次转让转给了谁，系统写（迁移 129）",
  },
  EntShareConfirm: {
    projectId: "哪个项目，自建项目用了别人客户时系统建（迁移 20261213230000）", followUpId: "待确认期间一起藏起来的首条沟通，系统写", customerId: "哪位客户，系统写", creatorId: "谁建的项目，系统写", contactId: "项目挂的联系人，系统写",
    state: "待确认 / 已同意 / 已拒绝 / 已作废，客户负责人点同意或拒绝、满 24 小时系统作废", createdAt: "申请那一刻，系统写", remindedAt: "满 90 分钟提醒那一刻，系统写", decidedAt: "处理那一刻，系统写", decidedById: "谁处理的，当前登录账号", reason: "拒绝理由，拒绝时必填；系统作废时记作废原因",
    termNote: "市场判定不合格 + 终止时的终止原因，建项目那一刻系统写",
  },
  EntProjectCold: {
    projectId: "哪个项目，标冷时系统建", coldDay: "从哪天冷的，系统算", level: "提醒到第几级，发提醒时系统写", deferCount: "三选一选「继续跟」的次数，负责人选时系统写（迁移 20261214030000）", deferNext: "下一次三选一卡出现的没动静天数，负责人选「继续跟」时系统写（迁移 20261214030000）",
  },
  EntFollowUpFirstValid: {
    followUpId: "哪条沟通，存的时候无效、后来改成有效时系统建（迁移 132）", at: "改成有效的那一刻，系统写、之后不改",
  },
  EntFollowJudgeNote: {
    followUpId: "哪条沟通，保存时系统建（迁移 20261204110000）", ok: "算不算首条有效沟通，系统判", text: "沟通框下面那一行的字，系统写", reason: "不算时的一句原因，系统写", version: "按哪版门槛判的，系统写", at: "判出的那一刻，系统写",
  },
  EntFollowAiJudge: {
    followUpId: "哪条沟通，规则判凑字 / 敷衍后系统复核时建（迁移 20261217020000）", status: "AI 复核结论：认真 / 不认真 / 未复核，系统写", hash: "复核时正文的指纹，系统写", model: "用的模型，系统写", note: "未复核时记「AI 未复核，按有效」，系统写", at: "复核的那一刻，系统写",
  },
  EntFollowUpInvalid: {
    followUpId: "哪条沟通，保存时判不算有效沟通系统建（迁移 198）", reason: "不算有效沟通的原因，系统写", at: "判出的那一刻，系统写",
  },
  EntFollowUpP2Pending: {
    followUpId: "哪条沟通，4 个待定入口带出时系统建（迁移 199）", entry: "哪个入口带出的，系统写", at: "记下的那一刻，系统写",
  },
  EntFollowUpDup: {
    followUpId: "哪条沟通，保存时判和自己上一条一字不差系统建（迁移 197）", prevId: "对上的上一条沟通编号，系统写", at: "判出重复的那一刻，系统写",
  },
  EntLeadMakeup: {
    userId: "补给谁：判无效时线索的负责人，系统记（lib/biz-core/invalid-makeup.ts，迁移 155）",
    projectId: "哪条线索判了无效，判死时系统记",
    line: "分配方向，从那条线索算数的分配记录抄过来",
    usedAt: "自动分配用掉的那一刻，系统写；撤销自动分配时清掉",
    usedAssignId: "用在哪条分配记录上，自动分配写分配记录时系统写",
    usedProjectId: "用在哪个项目上，同上",
    voidAt: "判无效的线索被恢复时系统作废，不给改",
    kind: "哪种待补：空 = 判无效记的，giveup = 主动放弃记的，系统写（迁移 161）",
  },
  EntLeadGiveUp: {
    userId: "谁放弃的：点「放弃」那一刻的负责人，系统记（lib/enterprise/lead-giveup.ts，迁移 160）",
    month: "北京自然月，系统按点的那一刻算，第 2 次起带「#2」，唯一键靠它挡并发", projectId: "放弃的哪条线索，系统记",
    reason: "放弃原因，销售在框里选（外出 / 忙不过来 / 其他），记下后不改", note: "选「其他」时销售写的那句，记下后不改",
    toUserId: "转给了谁，转成时系统写", makeupId: "给放弃人记的那条待补，系统写",
  },
  EntRequiredBlock: {
    at: "被拦的那一刻，系统写（lib/biz-core/required-block.ts，迁移 164）", userId: "谁被拦的，当前登录账号", projectId: "哪个项目，系统写",
    customerId: "那一刻项目挂的客户，系统照抄", phase: "被拦时项目的阶段，系统照抄", node: "被拦时项目的节点，系统照抄",
    toPhase: "想推到的阶段，系统按入口写；不知道的留空", toNode: "想推到的节点，同上",
    kind: "节点必填 / 线索验证 / 本节点沟通，按哪道关拦下系统写", missing: "缺哪几项（显示名），系统按那一刻的必填算",
    entry: "从哪儿推的（完成节点 / 看板拖动 / 首页AI 等），系统写", onBehalf: "直属上级代推被拦，系统按「仅上级推」判",
  },
  EntCustomerMerge: {
    kind: "客户 / 联系人 / 项目（第二批 2a 项目合并，lib/enterprise/project-merge.ts），合并时系统写（lib/enterprise/customer-merge.ts，迁移 171）", fromId: "被并掉的那位，合并时系统写", intoId: "留下的那位，合并时系统写",
    parentId: "第二批项目合并挂在哪张客户合并单下，系统写；这一批不写", status: "已合并 / 已撤回，合并、撤回时系统写", byUserId: "谁并的，当前登录账号",
    approvals: "第二批合并申请要同意的人和结论，系统写；这一批不写", fromName: "被并那位当时的名字，系统照抄", fromNo: "被并那位的客户编号，系统照抄",
    fromOwnerId: "被并那位当时的负责人，系统照抄", fromCreatorId: "被并那位的创建人，系统照抄（E-280 创建人记在合并单里可查）", fromChannelId: "被并那位的主渠道，系统照抄",
    fromTouchpoint: "被并那位的渠道触点，系统照抄", counts: "各类挪了几条，合并时系统数", detail: "挪动明细（撤回用），合并时系统写",
    at: "合并的那一刻，系统写", undoneAt: "撤回的那一刻，系统写", undoneById: "谁撤回的，当前登录账号", undoLeft: "撤回时没还原的那几条和原因，系统写",
  },
  EntMergeRequest: {
    fromId: "被并掉的那家，发起合并申请时系统写（lib/enterprise/merge-request.ts，迁移 174）", intoId: "留下的那家，发起时系统写", byUserId: "谁发起的，当前登录账号",
    status: "待同意 / 执行中 / 已合并 / 已拒绝 / 已失效 / 已撤回，系统按同意、拒绝、到期、再判、撤回写", reason: "拒绝、失效、撤回的一句原因，系统写",
    choices: "申请时勾的已核对、「是同一个人」，发起时系统照存", snapshot: "合并前两家和名下项目的快照，发起时系统写（再判、留痕用）",
    at: "发起的那一刻，系统写", expiresAt: "发起后第 5 个工作日的同一时刻，系统算", endedAt: "结束的那一刻，系统写", endedById: "谁结束的（系统判失效时空），当前登录账号",
    mergeId: "执行后的合并单，系统写", approvers: "关系字段",
  },
  // 放回公海每日限额台账（E-612，迁移 199）：lib/enterprise/release-cap.ts 系统写，界面只点批准 / 驳回
  EntReleaseCap: {
    userId: "放回的人，当前登录账号", day: "放回那一刻的北京日，系统算", kind: "放回的是客户还是项目，系统写", targetId: "放回的客户 / 项目，操作的对象",
    status: "已放回 / 待审批 / 已批准 / 已驳回 / 已作废：放回、批准、驳回、撤销、失效时系统写", reason: "选的退回原因，放回时照存", opts: "批准后照这个放（如验证放行），系统写",
    approverId: "审批人（直属上级），发起时系统按组织架构算；没有 / 停用 = 空交总管理", decidedById: "批准 / 驳回的人，当前登录账号", decidedAt: "批准 / 驳回 / 作废的时刻，系统写",
    note: "驳回理由（上级写）/ 作废原因（系统写）",
  },
  // 首次跟进「没联系上」记录（T-1372）：人勾选，其余系统写
  EntNoReach: {
    followUpId: "哪条沟通勾的，系统写", projectId: "哪个项目，系统写", ownerId: "记的时候的负责人，当前登录账号", callbackAt: "原来的收回时刻，系统算", saidAt: "原来的收回时刻，系统算",
    deferred: "这次顺延没有（次数没用完），系统算", createdAt: "系统写", remindedAt: "约的时间过了、提醒发出的那一刻，钟上系统写", endedAt: "这次顺延结束的那一刻，系统写",
  },
  // 手填原因的类别（T-1041）：系统写，人只改类别
  EntReasonClass: {
    source: "哪一类操作的原因，提交时系统写", sourceId: "那条东西的编号，系统写", hash: "原文指纹，系统写",
    status: "待归纳 / 已归 / 归不出 / 待确认，系统写", category: "生效的类别，AI 归或上级改", categoryId: "类别对应的字典项，系统写",
    aiCategory: "AI 当时归的类别，系统写", model: "用的模型，系统写", by: "AI / 人 / 系统，系统写", authorId: "写原因的人，当前登录账号",
    editedById: "改类别的人，当前登录账号", editedAt: "改类别的那一刻，系统写", tries: "定时补跑过几次，系统写", triedAt: "最近一次开跑的时刻，系统写",
    at: "登记的那一刻，系统写",
  },
  // 项目进程（T-0727）：人填类型、内容、时间（项目页记一条清掉联系人时）
  EntProjectNote: {
    id: "系统生成", projectId: "在哪个项目上记的", kind: "记一条里选的进程类型", content: "记一条里写的内容", node: "记的时候项目所在节点，系统取",
    ownerId: "记的人，当前登录账号", occurredAt: "记一条里的时间，默认现在", createdAt: "系统写", editedAt: "本人 30 分钟内改的时刻，系统写",
  },
  // 删除申请（T-1025）：人只写原因和拒绝理由
  EntDeleteRequest: {
    batchId: "同一批同号，系统写", kind: "删的是客户还是项目，按入口定", targetId: "要删的对象", targetName: "提交时的名字，系统取", customerId: "提交时所属客户，系统取",
    byUserId: "申请人，当前登录账号", reason: "原因原文，提交时填", status: "待处理 / 已同意 / 已拒绝 / 已撤回 / 已作废 / 直接删除，系统写",
    note: "拒绝理由（系统管理员写）/ 作废原因（系统写）", decidedById: "处理的人，当前登录账号", decidedAt: "处理的时刻，系统写", createdAt: "提交的时刻，系统写",
  },
  // 分错业务线申请（T-0435）：人只写理由和退回理由
  EntLineFix: {
    id: "系统生成", customerId: "报分错线的客户，当前页面的对象", projectId: "提交时客户名下唯一在跟的项目，系统取", customerName: "提交时的客户名，系统取",
    fromLine: "提交时客户的业务线，系统取", toLine: "另一条业务线，系统定", byUserId: "提交人（客户负责人），当前登录账号", reason: "理由原文，提交时填",
    status: "待确认 / 已同意 / 已退回 / 已撤回 / 已作废，系统写", note: "退回理由（市场管理写）/ 作废原因（系统写）", decidedById: "处理的人，当前登录账号",
    decidedAt: "处理的时刻，系统写", toUserId: "同意后自动分配到的接手人，系统写", createdAt: "提交的时刻，系统写", updatedAt: "系统写",
  },
  // 历史留存项目划转申请（T-0219，lib/enterprise/legacy-transfer.ts 系统写；界面只点申请 / 撤回 / 批准 / 驳回）
  EntLegacyTransfer: {
    projectId: "要划转的项目，操作的对象", customerId: "项目所属客户，发起时系统取", byUserId: "申请人（项目负责人），当前登录账号",
    approverId: "发起时的直属上级，系统按组织架构算（通知用，审核时现算）", fromPhase: "申请时项目所在阶段，系统取", fromNode: "申请时项目所在进程，系统取",
    fromResult: "申请时项目的结局，系统取", toPhase: "要划到的阶段，申请人选", toNode: "要划到的进程，申请人选", toResult: "目标结局，第一版恒为空，系统写",
    reason: "申请理由，申请人写", signDate: "签约日期（以前进过订单的必填，其余选填），申请人划到订单时填；批准时项目上仍空着才写进项目", offlineMarked: "这次生效有没有替项目打「提成已线下结清」，系统写", status: "待审核 / 已生效 / 已驳回 / 已撤回 / 已作废：申请、批准、驳回、撤回、失效时系统写", note: "驳回理由（审核人写）/ 作废原因（系统写）",
    decidedById: "批准 / 驳回 / 撤回的人，当前登录账号", decidedAt: "批准 / 驳回 / 撤回 / 作废的时刻，系统写",
  },
  EntProjectMergeRequest: {
    fromProjectId: "被并走的项目，发起时系统写（lib/enterprise/project-merge-request.ts，迁移 20261203210100-ent-project-merge-request）", fromOwnerId: "被并走的原负责人，发起时系统取项目负责人",
    intoProjectId: "留下的项目，发起时系统写", intoOwnerId: "留下项目的负责人，发起时系统取", customerId: "两个项目同属的客户，发起时系统取",
    byUserId: "谁发起的，当前登录账号", confirmerIds: "确认人名单，发起时系统按原负责人的实线上级 / 同线条线总管理 / 系统管理员算", confirmerRole: "确认人是哪一级，系统写",
    status: "待确认 / 执行中 / 已合并 / 已拒绝 / 已失效 / 已撤回，系统按确认、拒绝、到期、再判、撤回写", reason: "拒绝、失效、撤回的一句原因，系统写",
    snapshot: "发起时两个项目的快照，系统写（确认时比四项）", at: "发起的那一刻，系统写", expiresAt: "发起后第 5 个工作日的同一时刻，系统算",
    endedAt: "结束的那一刻，系统写", endedById: "谁结束的（系统判失效时为空）", mergeId: "确认后的合并单，系统写",
  },
  // E-850 重复咨询 v1（lib/enterprise/repeat-inquiry-v1.ts 系统写，没有哪一列是用户直接填的；选的结果由本人点按钮写进 status / memberUserId）
  EntRepeatTodo: {
    customerId: "撞到的客户，撞号时系统写", projectId: "撞号时那位客户在推的项目，系统写", ownerId: "待办给谁（撞号那一刻的现负责人），系统写",
    triggerUserId: "录入的人，系统写", followUpId: "推到负责人名下的那条沟通，系统写", status: "待选 / 自己继续跟 / 邀请协同 / 超时默认协同：负责人点选或 90 分钟到点系统写",
    memberUserId: "邀请协同选的人，或超时默认协同加进来的直属上级", remindCount: "已提醒几次，钟上系统加", nextRemindAt: "下次提醒的时刻，系统算（每 30 分钟）",
    dueAt: "90 分钟到点的时刻，系统算", decidedAt: "选定或超时默认的时刻，系统写", createdAt: "系统写",
  },
  EntChannelTenure: { channelId: "哪个渠道，系统带", userId: "这一任渠道负责人，跟着渠道表单、离职交接写", startAt: "接手时刻，系统写", regularAt: "转正日，还没有页面填，不填按接手满 3 个月", endAt: "换走时刻，系统写", byUserId: "做这次换人的人，当前登录账号", createdAt: "系统写" },
  EntChannelVisit: { customerId: "再来访的客户，系统带", projectId: "这次挂到的项目，系统带", followUpId: "这次记下的沟通，系统带", channelId: "录入时选的渠道", channelOwnerId: "写入那一刻渠道的负责人，系统读", at: "来访时刻，系统写", byUserId: "录入人，当前登录账号", entry: "从哪个入口录的，系统写", state: "判分支时的客户状态，系统写", stuck: "沉睡客户这次没收回公海，系统写", diffPhone: "合并核实时系统写（下一张单）", mergedAt: "合并核实时系统写（下一张单）", releaseLogId: "这次收回公海的留痕，系统写" },
  EntChannelCreditOk: { projectId: "协助奖那一行的项目，系统带", visitId: "协助奖那一行的来访，系统带", ok: "市场管理点的算 / 不算", note: "市场管理写的原因，不算必填", byUserId: "定的人，当前登录账号", at: "定的时刻，系统写" },
  EntPoolInvalidLog: { customerId: "被标无效的客户，系统带", at: "标的时刻，系统写", byUserId: "标的人，当前登录账号", reason: "标无效时写的原因，可不写", restoredAt: "恢复时刻，系统写", restoredById: "恢复的人，当前登录账号" },
  EntRepeatEntry: {
    followUpId: "那条重复咨询沟通的 id，系统写（一条沟通一行）", userId: "录入的人（重复咨询触发人），系统写", customerId: "撞到的客户，系统写", ownerId: "沟通记到谁名下（撞号那一刻的现负责人），系统写", createdAt: "系统写",
  },
  EntRepeatCreateGate: {
    numberValue: "撞的号码，系统写", userId: "新建人，当前登录账号", payload: "要新建的内容，系统写", prevAt: "这个号码上一次新建的时刻，系统算",
    approverId: "审批人（新建人的直属上级，24 小时没处理转总管理），系统算", status: "待审批 / 已批准 / 已拒绝：审批人点，系统写",
    escalatedAt: "转总管理的时刻，系统写", decidedById: "点批准 / 拒绝的人，当前登录账号", decidedAt: "点的时刻，系统写", rejectReason: "拒绝原因，审批人点拒绝时填", createdAt: "系统写",
  },
  EntMergeApprover: {
    requestId: "哪张申请，发起时系统写", request: "关系字段", userId: "要谁同意，系统按两家负责人和同事项目负责人算", why: "凭什么要他同意，系统写",
    projects: "他涉及的项目，系统写", status: "待同意 / 同意 / 拒绝，本人点", note: "拒绝时本人写的一句话", decidedAt: "本人同意 / 拒绝的那一刻，系统写",
    fromUserId: "超时转上级时从谁转来，通知升级链定了再写；这一阶段不写", transferredAt: "超时转上级的那一刻，同上不写", createdAt: "系统写",
  },
  EntReplyOverdue: {
    projectId: "哪个项目，超时未跟进那条链起头时系统建（迁移 150）", anchorAt: "起链时的超时基准，系统按指定回复时间写", holderId: "链上眼下这一位，系统写",
    since: "这一位的计时起点，系统写", overdueAt: "超时提醒发出的那一刻，钟上系统写", overdue2At: "第二次提醒（60 分钟那次）发出的那一刻，钟上系统写", tried: "这一轮超时过的人，自动转时系统写",
    transfers: "自动转了几次，系统加", stoppedAt: "记了有效沟通或出了范围、链停下的那一刻，系统写",
  },
};

/**
 * 系统事实：记「事情怎么发生的」，由系统在那一刻写。每个字段写明：
 *   写入方 —— 仓库里写它的文件（相对仓库根）；审计核这个文件还在写这个字段（粗查：文件里有 `字段: 值` 或 `.字段 = 值`，`字段: true` 那种 select 不算）
 *   说明   —— 什么时候写、写什么
 *   仓库外 —— 写入方为空时必填：现在是谁在写（比如一次性回填脚本），为什么仓库里没有；这类字段审计单独报出来，清单钉死
 *   漏写   —— 可选：已知哪些建法 / 路径不写它（复盘查出来的），留在这里显眼，补上就删
 * 同时能手改的（客户分配、渠道负责人）照样在 可写 里，这里另外要求它有系统写入方。
 */
type 系统事实项 = { 写入方: string[]; 说明: string; 仓库外?: string; 漏写?: string };
const 系统事实: Record<string, Record<string, 系统事实项>> = {
  // 话术库（2026-12-11，迁移 20261211120000）：packs/coach/lib/script-lib.ts 系统写
  EntScript: {
    sourceKind: { 写入方: ["src/packs/coach/lib/script-lib.ts"], 说明: "手写 / 录音：新建时按入口定，用户界面不选（录音加精确认时写）" },
    sourceRecordingId: { 写入方: ["src/packs/coach/lib/script-lib.ts"], 说明: "来源录音 id：录音加精时系统写，手写为空" },
    createdById: { 写入方: ["src/packs/coach/lib/script-lib.ts"], 说明: "创建人，当前登录账号（不能代别人）" },
    deletedAt: { 写入方: ["src/packs/coach/lib/script-lib.ts"], 说明: "删除时系统写的软删时刻" },
  },
  // 录音加精（2026-12-11，迁移 20261211130000）：packs/coach/lib/recording-star.ts 系统写
  EntRecordingStar: {
    attachmentId: { 写入方: ["src/packs/coach/lib/recording-star.ts"], 说明: "被提名的录音附件，提名时按所点的录音定" },
    followUpId: { 写入方: ["src/packs/coach/lib/recording-star.ts"], 说明: "录音所在沟通记录，提名时系统带上" },
    status: { 写入方: ["src/packs/coach/lib/recording-star.ts"], 说明: "待确认 / 已确认 / 驳回 / 撤销，随提名、确认、驳回、撤销动作系统改" },
    nominatorId: { 写入方: ["src/packs/coach/lib/recording-star.ts"], 说明: "提名人，提名时记当前登录账号（不能代别人）" },
    decidedById: { 写入方: ["src/packs/coach/lib/recording-star.ts"], 说明: "确认 / 驳回的人，当前登录账号" },
    decidedAt: { 写入方: ["src/packs/coach/lib/recording-star.ts"], 说明: "确认 / 驳回时刻，系统写" },
    scriptId: { 写入方: ["src/packs/coach/lib/recording-star.ts"], 说明: "确认后生成的话术 id，系统写" },
  },
  EntRecordingStarVote: {
    starId: { 写入方: ["src/packs/coach/lib/recording-star.ts"], 说明: "这张票属于哪条提名，投票时系统带上" },
    userId: { 写入方: ["src/packs/coach/lib/recording-star.ts"], 说明: "投票人，投票时记当前登录账号（不能代别人）" },
    roles: { 写入方: ["src/packs/coach/lib/recording-star.ts"], 说明: "这张票顶的确认人类别，系统按投票人身份算" },
  },
  // 能力打分（2026-12-13，迁移 20261213100000）：packs/coach/lib/skill-score-entry.ts 系统写
  EntSkillScore: {
    month: { 写入方: ["src/packs/coach/lib/skill-score-entry.ts"], 说明: "月份，提交时按注入时钟（北京时间）算，不能选别的月" },
    subjectId: { 写入方: ["src/packs/coach/lib/skill-score-entry.ts"], 说明: "被评人，提交时按所点的那一行定，服务端核过在打分范围内" },
    party: { 写入方: ["src/packs/coach/lib/skill-score-entry.ts"], 说明: "上级 / 自评，按点的是「打分」还是「自评」定" },
    raterId: { 写入方: ["src/packs/coach/lib/skill-score-entry.ts"], 说明: "打分人，当前登录账号（不能代别人）" },
    revision: { 写入方: ["src/packs/coach/lib/skill-score-entry.ts"], 说明: "第几次写，首次 1、每覆盖一次 +1，系统算" },
    ratedAt: { 写入方: ["src/packs/coach/lib/skill-score-entry.ts"], 说明: "最近一次提交时刻，系统写（注入时钟）" },
    weightSource: { 写入方: ["src/packs/coach/lib/skill-score-entry.ts"], 说明: "当月用的权重来源（公司默认 / 单独一套），该人该月第一次有分时按当时设置锁定" },
    weightVersion: { 写入方: ["src/packs/coach/lib/skill-score-entry.ts"], 说明: "当月用的权重版本号，同上锁定" },
    weights: { 写入方: ["src/packs/coach/lib/skill-score-entry.ts"], 说明: "当月用的五项权重快照，同上锁定，之后改权重不回改" },
    parties: { 写入方: ["src/packs/coach/lib/skill-score-entry.ts"], 说明: "写这一行时的参与方设置快照，系统写" },
  },
  EntScriptScene: {
    sortOrder: { 写入方: ["src/packs/coach/lib/script-lib.ts"], 说明: "场景顺序，新增时排最后、默认四项按 0–3 补，界面暂不改顺序" },
    preset: { 写入方: ["src/packs/coach/lib/script-lib.ts"], 说明: "默认四项补进时置 true（可改名、不可停用），用户新增的为 false" },
    disabledAt: { 写入方: ["src/packs/coach/lib/script-lib.ts"], 说明: "系统管理员点停用时系统写的时刻" },
    createdById: { 写入方: ["src/packs/coach/lib/script-lib.ts"], 说明: "新增场景的人，当前登录账号" },
  },
  Customer: {
    poolPrevOwnerId: {
      写入方: ["src/lib/biz-core/owner-log-db.ts", "src/lib/enterprise/pool-owner-backfill.ts", "src/lib/enterprise/pool-prev-owner-backfill.ts"],
      说明: "最近一次放进公海时的原负责人（迁移 20261203220100，E-417 包 1）：和 pool-release 留痕同一笔事务写（owner-log-db.ts 记客户放回人），出公海不清；老数据由 scripts/pool-prev-owner-backfill.ts 回填",
    },
    flowLine: {
      写入方: ["src/lib/enterprise/flow-line.ts"],
      说明: "流转线（迁移 158，32G）：名下线索最近一次写的流转线，跟着 Project.flowLine 一起写（flow-line.ts 写流转线，裸 SQL 不碰 updatedAt）；公海按线可见用它",
      仓库外: "老数据由一次性定线脚本回填（r20-按线定线）",
    },
    assignLock: {
      写入方: ["src/lib/enterprise/assign-lock.ts"],
      说明: "分配方式「人工锁定」标记（迁移 20261213200000，1213A-B3）：有人在页面上手动改分配方式时系统写（assign-lock.ts），「跟项目推」的重算跳过它；存量由 scripts/ent-assign-lock-backfill.ts 另写",
    },
    assignWay: {
      写入方: ["src/lib/biz-core/customer-assign-way.ts", "src/lib/enterprise-import/clean.ts"],
      说明: "客户分配（怎么到销售手上）：分配 / 领取 / 市场转销售时系统按字典「客户分配」当时的叫法写（customer-assign-way.ts）；导入时按「分配方式」一列写（clean.ts）；表单上也能手改",
    },
    channelOwnerId: {
      写入方: ["src/lib/attribution.ts", "src/app/(app)/customers/actions.ts", "src/lib/enterprise-import/apply.ts"],
      说明: "渠道负责人：按来源渠道当时的负责人系统带出（attribution.ts 算，保存客户 / 导入时写）；表单上也能手改",
      漏写: "11-17 复盘第 6 类：正式库 1,658 位客户有来源渠道、渠道负责人是空的，推断是迁移脚本直接写库漏的（仓库里的路径都会写）",
    },
  },
  Project: {
    signOwnerId: {
      写入方: ["src/lib/project-core/sign-owner.ts", "src/lib/enterprise-import/project-target.ts"],
      说明: "签约负责人（迁移 20261228120000，T-1487）：进订单那一刻系统写当时的负责人，划出订单清空",
    },
    poolPrevOwnerId: {
      写入方: ["src/lib/biz-core/owner-log-db.ts", "src/lib/enterprise/pool-prev-owner-backfill.ts"],
      说明: "最近一次放进公海时的原负责人（迁移 20261203220000，E-417 包 1）：和 pool-release 留痕同一笔事务写（biz-core/owner-log-db.ts 记放回人，导入、离职、客户连带都走它），出公海不清；老数据由 scripts/pool-prev-owner-backfill.ts 回填",
    },
    flowLine: {
      写入方: ["src/lib/enterprise/flow-line.ts"],
      说明: "流转线（迁移 157，32G）：内贸 / 外贸，市场分配那一刻按方向写、销售 / 市场新增按新增人事业部写、管理手动指定按接收人事业部改；超时转、公海领取不改（规则见 flow-line-core.ts）；超时转只在这条线里转",
      仓库外: "老数据由一次性定线脚本回填（r20-按线定线）",
    },
    assignMode: {
      写入方: ["src/lib/project-core/proj-fields.ts", "src/lib/enterprise/market-transfer.ts"],
      说明: "新建线索 / 项目时选的分配方式，建的那一刻记下，之后不改（11-01 会议 §3，lib/flows/after-create-assign.ts）；市场转销售带走的线索补写。" +
        "线索转化（project/from-lead.ts 按建给谁）、导入建项目（enterprise-import/apply.ts 导入分配方式，按原表那一行）也经 proj-fields.ts 新项目默认值 写（11-17 复盘第 5 类补上）",
      漏写: "仓库里的建项目路径都写了；仓库外的潜客培育补数脚本（fill-nurture.mjs，按 nurture.ts 约定）建的项目不写，补写之前的存量也没回填：11-17 补数前正式库 6,799 个项目里只有 124 个有值",
    },
    importedAt: {
      写入方: ["src/lib/enterprise-import/project-target.ts", "src/lib/enterprise-import/apply.ts", "src/lib/project/import-history-db.ts"],
      说明: "导入标记（迁移 193，客户 E-577）：导入写进来的项目落库时刻，导入建项目时系统写（建项目 / 线索落项目），老数据由启动回填（导入标记回填一次）补；只读、没有编辑入口",
    },
    importTodo: {
      写入方: ["src/lib/project/import-history-db.ts"],
      说明: "导入线索待办类（迁移 194，E-577）：历史待补 / 待认领，只在一次性回填里按「创建人 vs 负责人」给外贸线负责人名下的老导入项目定下、静态不变（新导入 / 同步一律留空）；是不是还算待办现算（import-history.ts）",
    },
    poolTagAt: {
      写入方: ["src/lib/project/import-history-db.ts", "src/lib/biz-core/import-history-read.ts"],
      说明: "导入后未沟通即放回公海小标（迁移 197，E-604 三）：导入的线索项目手动放回公海那一刻、负责人在这位客户上没记过有效沟通就写当时的 pooledAt；只有 poolTagAt = pooledAt 才算现在带着，被领走再进公海自动失效",
      仓库外: "历史已放回的不补标，除非跑 导入未沟通放回标回填（默认不跑，要 CRM_POOL_TAG_BACKFILL=1 并先向客户报数和名单）",
    },
    historyHideAt: {
      写入方: ["src/lib/biz-core/history-hide.ts"],
      说明: "历史导入隐藏标记（迁移 20261203000000，客户 E-679）：服务方批量写入的时刻，公海页默认据此隐藏「全项目都没人动过」的客户；代码里只有 清历史隐藏标记 一处会清（写沟通、删 / 撤销 / 合并 / 软删重算的入口都调它，tests/history-hide-guard.test.ts 守着），没有编辑入口",
      仓库外: "标记由服务方的一次性写入脚本（e62k-write，客户目录里）写，仓库里的代码不写；不进团队同步（企业版不同步）",
    },
    sourceLeadId: {
      写入方: ["src/lib/project/from-lead.ts"],
      说明: "线索转项目时系统记下是哪条线索来的，之后不改",
    },
    source: {
      写入方: [],
      说明: "项目来源（迁移 151）：「历史沟通分析」= history-analysis（lib/project-core/system-created.ts 历史分析来源），建好不改；项目详情只读显示「数据来源：历史分析」标签",
      仓库外: "只有一次性回填脚本写（客户目录里的脚本直接写库，照 system-created.ts 的回填约定），仓库里的建项目路径都不写；空 = 系统里建的",
    },
    repeatOfCustomerId: {
      写入方: ["src/lib/enterprise/dedupe-claim.ts"],
      说明: "老客户重复咨询的原始客户（迁移 163，客户 E-218）：出口 C、查重领取建带「老客户重复咨询」标记的线索时系统写撞上的那位客户，之后不改、没有编辑入口；详情只读显示原始客户编号，检索 / 统计读它不读名字",
    },
    repeatSeq: {
      写入方: ["src/lib/enterprise/dedupe-claim.ts"],
      说明: "这位客户的第几次重复咨询（迁移 163）：只有出口 C 建时系统按已有非空最大号 + 1 写（含回收站、已结束的），查重领取建的写空、不占号；(原始客户, 序号) 唯一；项目名第 2 次起的「-2」「-3」按它取，之后不改",
    },
    importBatch: {
      写入方: [],
      说明: "回填批次号（迁移 151）：同一次回填同一个值，按批核对、撤回用，界面不改",
      仓库外: "同 source：只有一次性回填脚本写，仓库里没有写入方",
    },
  },
  Task: {
    tagProjectId: {
      写入方: ["src/app/(app)/customers/[id]/actions.ts"],
      说明: "待办 / 计划选填的项目（T-1360，E-1666）：建、改框里人选，记沟通顺手建的带沟通挂的项目；只用来显示",
    },
    carriedFrom: {
      写入方: ["src/lib/biz-core/carry-tasks.ts"],
      说明: "从谁手里接手带来（迁移 195，客户 E-597 四.3）：换负责人搬待办 / 计划时系统记原负责人姓名，页面标「从 某某 接手带来」；撤销还回去时清空，不给手改",
    },
  },
  FollowUp: {
    afterSale: {
      写入方: ["src/lib/flows/project-follow.ts", "src/app/(app)/customers/[id]/actions.ts"],
      说明: "售后回访（迁移 172，客户 E-282 / E-283）：挂在交付结清的项目上记的沟通，记的那一刻系统打上（项目页 记项目沟通、客户页 saveFollowUp），之后不改、不给手改；项目撤回交付结清了也留着",
    },
  },
  FollowPlan: {
    tagProjectId: {
      写入方: ["src/app/(app)/customers/[id]/actions.ts"],
      说明: "待办 / 计划选填的项目（T-1360，E-1666）：建、改框里人选，记沟通顺手建的带沟通挂的项目；只用来显示",
    },
    carriedFrom: {
      写入方: ["src/lib/biz-core/carry-tasks.ts"],
      说明: "从谁手里接手带来（迁移 196，客户 E-597 四.3）：换负责人搬待办 / 计划时系统记原负责人姓名，页面标「从 某某 接手带来」；撤销还回去时清空，不给手改",
    },
    afterSaleProjectId: {
      写入方: ["src/app/(app)/customers/[id]/actions.ts"],
      说明: "下次回访（迁移 173）：记售后回访时顺手排的计划，系统记下是给哪个交付结清项目排的（saveFollowUp 附带计划），完成计划时默认挂回它；不建外键，核不过当普通计划",
    },
    projectId: {
      写入方: ["src/lib/project/mql.ts"],
      说明: "培育计划是哪个项目判的（迁移 179，客户 E-396）：判 MQL 不合格系统建计划时写，之后不改；项目离开潜客培育时按它找要撤的计划，不建外键，旧计划为空不动",
    },
    autoBy: {
      写入方: ["src/lib/project/mql.ts"],
      说明: "自动建的来源标记（迁移 180，客户 E-396）：判 MQL 不合格建的写 mql-nurture，人手加的为空；只有它 + projectId 对得上的计划才会随项目离开潜客培育被撤",
    },
  },
  EntLeadAssign: {
    way: {
      写入方: ["src/app/(app)/leads/assign-actions.ts"],
      说明: "分配方式（字典「分配方式」当时的叫法），按谁点的系统记：手动分=指定分配，自动分=自动分配，不让人填",
    },
  },
};

/** 系统事实里「仓库里没有任何写入方」的字段，钉死在这里：多一个（新加的系统事实没人写）或少一个（补上了写入方）都要来改这里 */
const 系统事实无写入方 = ["Project.importBatch", "Project.source"];

/** 名字一看就是系统事实的字段（分配方式、导入批次），不管在哪个模型，都得进 系统事实 */
const 像系统事实 = /^(assignWay|assignMode|importBatch)$/;

/** 粗查：这个文件里有没有写这个字段（`字段: 值` 或 `.字段 = 值`；`字段: true` 是 select，不算） */
function 写了(文件: string, 字段: string): boolean {
  const t = fs.readFileSync(path.resolve(__dirname, "..", 文件), "utf8");
  return new RegExp(`\\b${字段}\\s*:\\s*(?!true\\b)[^\\s,}]|\\.${字段}\\s*=(?!=)`).test(t);
}

/** 已知缺口：有字段、没写入路径。留在这里是为了让它一直显眼 */
/** 已知缺口：有字段、没写入路径。留在这里是为了让它一直显眼。
 *  2026-09-14 清空：FollowUp.attachment / attachSize 是纯死字段，已从 schema 删除
 *  （已有库里的列留着不读，迁移规矩只加不删）。 */
const 已知缺口: Record<string, Record<string, string>> = {
  // 企业版渠道投入种类（迁移 20261203040100，4.2 阶段 1）：列和算法先落，录入界面在阶段 2
  EntChannelInvest: { kind: "阶段 1 只加列，库默认「消耗」，addChannelInvest 还不收这一列。阶段 2 做录入界面时挪进可写" },
  // 团队版项目模式 1a：进组状态 1a 拉人一律 JOINED（系统写），等 1b 进组邀请补上「已邀请 / 没接受」
  ProjectMember: { inviteStatus: "1a 拉人一律写 JOINED；用户能动它要等 1b 进组邀请（团队版会话）" },
  // 企业版组织架构（2026-10-24）：这一步只有表和 helper，设置里的「组织架构」页在下一个 PR，到时挪进 可写
  EntDept: { name: "设置里的组织架构页在下一个 PR 才有写入口", parentId: "设置里的组织架构页在下一个 PR 才有写入口", sort: "设置里的组织架构页在下一个 PR 才有写入口" },
  // 企业版录音点评（2026-11-22，迁移 162）：表在 PR2 一次建全（迁移只加表），这几列等后面的 PR 才写
  EntCoachRecording: {
    durationMs: "PR4 转写前服务端用 ffprobe 算（不信客户端）", sampleRate: "PR4 转写前服务端用 ffprobe 读出来，定用哪个引擎", interrupts: "PR3 按住说话 / 点按录音被打断时系统写",
    transcript: "PR4 腾讯云转写回来的全文，系统写", segments: "PR4 腾讯云转写回来的分段，系统写", speakers: "PR4 腾讯云转写认出的说话人数，系统写", heldStatus: "系统自动放弃时记放弃前的状态，还原或删文件时清掉", heldError: "系统自动放弃时记放弃前的原因，还原或删文件时清掉",
    engine: "PR4 提交转写时系统写用的哪个引擎", asrTaskId: "PR4 提交转写时系统写腾讯云任务号", asrSubmittedAt: "PR4 提交转写时系统写提交时刻",
    draftTitle: "PR5 AI 整理出的主题、确认框里改过的也存这里", draftBody: "PR5 AI 整理出的要点、确认框里改过的也存这里", error: "PR4 / PR5 转写或整理失败时系统写给人看的原因",
    topicId: "PR5 确认发出时系统写对应的主题", remindedAt: "PR6 草稿到期前一天提醒时系统写", audioPurgedAt: "PR6 录音 180 天到期删音频时系统写", purpose: "T-0519 点评 / 沟通：开始时按入口定，不让人填", followUpId: "T-0519 沟通录音保存时系统写对应的沟通", recToken: "1213A 第六轮：开录 / 接着录时客户端生成的幂等号，系统写，不让人填",
  },
  EntMember: {
    userId: "设置里的组织架构页在下一个 PR 才有写入口", deptId: "设置里的组织架构页在下一个 PR 才有写入口", bizRole: "设置里的组织架构页在下一个 PR 才有写入口",
    line: "设置里的组织架构页在下一个 PR 才有写入口", managerId: "设置里的组织架构页在下一个 PR 才有写入口", dottedManagerId: "设置里的组织架构页在下一个 PR 才有写入口",
  },
};

const 不审 = new Set(["User", "WorkspaceAccount", "FollowUpSource", "AuditLog", "Setting"]);

describe("每个模型的每个字段都有归属", () => {
  const 全部 = 标量字段();
  for (const [model, fields] of Object.entries(全部)) {
    if (不审.has(model)) continue;
    it(`${model}：${fields.length} 个字段都能改，或者说清为什么不能`, () => {
      const 没归类 = fields.filter(
        (f) => !可写[model]?.includes(f) && !派生[model]?.[f] && !系统事实[model]?.[f] && !已知缺口[model]?.[f],
      );
      expect(没归类, `${model} 里这些字段既不能改、也没说明为什么：${没归类.join("、")}`).toEqual([]);
    });
  }

  it("可写清单里不能有 schema 里根本没有的字段——那是改了表忘了改这里", () => {
    const 全部 = 标量字段();
    for (const [model, fields] of Object.entries(可写)) {
      const 多出 = fields.filter((f) => !全部[model]?.includes(f));
      expect(多出, `${model} 的可写清单里有 schema 没有的字段：${多出.join("、")}`).toEqual([]);
    }
  });

  it("系统事实：每个字段都在 schema 里，不和 派生 重复列", () => {
    const 全部 = 标量字段();
    for (const [model, fs_] of Object.entries(系统事实)) {
      for (const f of Object.keys(fs_)) {
        expect(全部[model]?.includes(f), `系统事实里的 ${model}.${f} schema 里没有`).toBe(true);
        expect(派生[model]?.[f], `${model}.${f} 同时列在 派生 和 系统事实 里，留一处（系统事实）`).toBeUndefined();
      }
    }
  });

  it("系统事实：列出的写入方文件都在、而且还在写这个字段", () => {
    const 不对: string[] = [];
    for (const [model, fs_] of Object.entries(系统事实)) {
      for (const [f, 项] of Object.entries(fs_)) {
        expect(项.说明.length, `${model}.${f} 没写说明`).toBeGreaterThan(10);
        for (const 文件 of 项.写入方) {
          if (!fs.existsSync(path.resolve(__dirname, "..", 文件))) 不对.push(`${model}.${f}：${文件} 不存在`);
          else if (!写了(文件, f)) 不对.push(`${model}.${f}：${文件} 里找不到写它的地方`);
        }
      }
    }
    expect(不对, `系统事实的写入方对不上（文件搬了 / 不再写了就改清单，真没人写了就是缺口）：\n${不对.join("\n")}`).toEqual([]);
  });

  it("系统事实：没有任何写入方的字段单独报出来，清单钉死（新加的没人写 / 补上了写入方都要来改）", () => {
    const 没写入方 = Object.entries(系统事实)
      .flatMap(([model, fs_]) => Object.entries(fs_).filter(([, 项]) => 项.写入方.length === 0).map(([f]) => `${model}.${f}`))
      .sort();
    for (const k of 没写入方) {
      const [model, f] = k.split(".");
      expect((系统事实[model][f].仓库外 ?? "").length, `${k} 没有任何写入方，也没写现在是谁在写（仓库外）`).toBeGreaterThan(10);
    }
    expect(没写入方, `这些系统事实字段仓库里没有任何写入方：${没写入方.join("、")}`).toEqual(系统事实无写入方);
  });

  it("名字像系统事实的字段（分配方式 / 导入批次）都进了 系统事实，不能只算「可写」或「派生」就放过", () => {
    const 漏 = Object.entries(标量字段())
      .filter(([model]) => !不审.has(model))
      .flatMap(([model, fields]) => fields.filter((f) => 像系统事实.test(f) && !系统事实[model]?.[f]).map((f) => `${model}.${f}`));
    expect(漏, `这些字段记的是「怎么发生的」，要列系统写入方：${漏.join("、")}`).toEqual([]);
  });

  it("已知缺口是要还的债：每条都要有说明", () => {
    for (const [model, gaps] of Object.entries(已知缺口)) {
      for (const [f, why] of Object.entries(gaps)) expect(why.length, `${model}.${f} 没写为什么`).toBeGreaterThan(10);
    }
  });
});
