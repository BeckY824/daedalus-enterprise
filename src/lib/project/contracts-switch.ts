import { 新功能开着, 能力表 } from "@/lib/capability";
import { 结算开着 } from "./settle-switch";

/**
 * 「多合同」开着没有（金额第二刀 A 单）：随「财务管理」——财务管理开着、且多合同自己的开关显式 true 才算开；没设 / 读不到 / 值非法一律关，默认关。
 * 开 = 设置页「功能开关 → 多合同」拨（库里 enterprise.cap.multi-contract = true）；关 = 拨回或删键，立即回到改前：合同金额一律取项目上那一格，多合同表整张不读。
 * 同步函数（开关值走进程内缓存，见 capability-store.ts）；不看日期。读合同金额的所有服务端入口先调这一个（见 contracts-db.ts 的 按开关带合同合计）。
 */
export function 多合同开着(): boolean {
  return 结算开着() && 新功能开着(能力表.多合同);
}
