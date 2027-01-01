/** 从 lib/project/proof-card 拆出来、企业版也要用的那几个：只靠底层，说明见原文件 */
import { 其他原因项 } from "@/lib/project-core/proof-rules";

export const 发票作废原因选项 = ["开错了", "客户退票", "重新开具", "金额调整", 其他原因项] as const;

/** 改发票金额的原因（T-0751，E-1492）：写法和作废原因一致 */
export const 发票改金额原因选项 = ["金额录错了", "币种选错了", "和发票票面对不上", 其他原因项] as const;

export const 撤销确认原因选项 = ["金额录错了", "到账日期不对", "重复确认", "凭证有误"] as const;

/** 凭证只收图片和 PDF（界面 accept 和服务端同一份） */
export const 退回原因选项 = ["凭证看不清", "金额对不上", "不是这笔回款的凭证", "文件有误", 其他原因项] as const;
