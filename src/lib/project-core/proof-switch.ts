import { 新功能开着 } from "@/lib/capability";
import { 开票按金额开着 } from "@/lib/project-core/invoice-by-amount-switch";
import { 发票录金额, 凭证谁能传, 确认后财务能改已开票, type 凭证上传口径 } from "@/lib/project-core/voucher-defaults";

export { 财务板块开着 } from "@/lib/project-core/finance-board/switch";

export const 凭证键 = "finance-proof";

/** 三处答案：服务端调用时从这里取；用例传别的口径时改这个对象（只在用例里写，生产代码不动）。proof-db 重新导出，老用例照 import */
export const 口径 = { 发票录金额, 凭证谁能传: 凭证谁能传 as 凭证上传口径, 确认后财务能改已开票 };

/**
 * 「发票、回款凭证与财务确认」开着没有（金额第二刀 B1 单）：随「财务管理」和「去勾选」——两个都开着、且这一项自己显式 true 才算开；没设 / 读不到 / 值非法一律关，默认关。
 * 要求去勾选（金额第二刀 M）：发票合计是「已开票」的来源，去勾选关着时开票页仍读旧勾选，发票录了也对不上数，所以这个组合不生效。
 * 开 = 写能力开关 finance-proof = true（按授权模式还要授权文件含它）；关 = 写 false 或删键，立即回到改前：发票表、凭证附件、确认列整套不读不写，
 * 已有的数据留着、读取时忽略（凭证附件在开关关着时下载 404）。同步函数（开关值走进程内缓存）；不看日期。
 */
export function 凭证开着(): boolean {
  return 开票按金额开着() && 新功能开着(凭证键);
}

/** 已开票读者要不要把有效发票合计进来：凭证开着 且 录金额口径（不录金额时发票没有数，已开票仍是手填数） */
export const 发票合计生效 = (): boolean => 凭证开着() && 口径.发票录金额;
