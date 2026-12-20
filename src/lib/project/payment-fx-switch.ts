import { 新功能开着 } from "@/lib/capability";
import { 结算开着 } from "./settle-switch";

export const 回款汇率键 = "payment-fx";

/**
 * 回款汇率开着没有（金额第二刀 修）：随「财务管理」——财务管理开着、且这一项自己显式 true 才算开；没设 / 读不到 / 值非法一律关，默认关。
 * 关着：记外币回款不取汇率、不存、回款卡不显示汇率行和折合人民币、复盘 / 数据页的已回款 / 待回款不折算，一字不差回到线上；已存的汇率数据留着、读取时忽略。
 * 开 = 写能力开关 payment-fx = true（不登记能力表，同 invoice-by-amount / finance-proof）。同步函数（开关值走进程内缓存）；不看日期。
 */
export const 回款汇率开着 = (): boolean => 结算开着() && 新功能开着(回款汇率键);
