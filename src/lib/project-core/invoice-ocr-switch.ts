import { 新功能开着, 能力表 } from "@/lib/capability";
import { 结算开着 } from "./settle-switch";

/**
 * 「发票自动识别」开着没有（1216 识别审后改）：随「财务管理」——财务管理开着、且这一项自己显式 true 才算开；没设 / 读不到 / 值非法一律关，默认关。
 * 开 = 设置页「功能开关 → 发票自动识别」拨（库里 enterprise.cap.invoice-ocr = true）；关 = 拨回或删键，立即回到手填：
 * 接口 /api/invoice/ocr 回 404、发票卡不摆「上传发票自动填」，别的发票功能（新增 / 改 / 作废 / 附件）不受影响。
 * 同步函数（开关值走进程内缓存）；不看日期。
 */
export function 发票识别开着(): boolean {
  return 结算开着() && 新功能开着(能力表.发票识别);
}
