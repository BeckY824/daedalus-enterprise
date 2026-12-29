/** 项目页各张卡的锚点名和「点进去落到那张卡」的链接。零依赖：首页也用，别从 proof-card.ts 引（会把整份发票凭证规则带进首屏） */
export const 发票卡落点 = "project-invoices-fold";
/** 回款卡里第一笔等这个人确认的那一行 */
export const 到账落点 = "project-pay-wait";
/** 退款卡（登记退款、确认取消都在这张） */
export const 退款卡落点 = "project-refund";
/** 「财务办理」里的开票申请卡 */
export const 开票申请落点 = "project-invoice-ask";
/** 沟通卡顶上那几条教练点评 */
export const 点评落点 = "coach-topics";
/** 首页待回复「去联系」的落点：沟通卡（T-1564） */
export const 沟通卡落点 = "project-follow";
/** 消息点进项目页就展开、滚到那张卡（T-1549）；?card= 给跳转丢了锚点时用 */
export const 到卡 = (projectId: string, 落点: string) => `/projects/${projectId}?card=${落点}#${落点}`;
/** 项目金额总览卡（填结算、确认结算在这张） */
export const 金额总览落点 = "project-amount";
/** 回款卡（凭证被退回、催补传的消息落到这张） */
export const 回款落点 = "project-payments-fold";
/** 合同补充卡（订单确认被退回、合同请重传：原因写在这张上） */
export const 合同补充落点 = "project-contract-extra";
/** 付款阶段卡（各段金额没调好、请财务核对） */
export const 付款阶段落点 = "project-stages";
/** 交付卡（催填验收） */
export const 交付落点 = "project-delivery-fold";
/** 项目组卡（有人申请入组的消息落到这张） */
export const 项目组落点 = "project-team-fold";
/** 线索验证面板：平时不在页上，消息点进来自动打开（ProjectDetail） */
export const 验证落点 = "lead-verify";
/** 提成卡（改了分配的通知落到这张） */
export const 提成落点 = "project-commission-fold";
