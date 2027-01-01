/** 从 lib/project/order-amount 拆出来、企业版也要用的那几个：只靠底层，说明见原文件 */

/** 取这几列就够订单展示金额用（select 里展开）。关着「财务管理」用它（没有结算三列 = 视同没有新列） */
export export const 订单金额列 = { phase: true, amount: true, currency: true, contractAmount: true, contractCurrency: true } as const;
