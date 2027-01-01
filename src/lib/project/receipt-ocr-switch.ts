import { 新功能开着, 能力表 } from "@/lib/capability";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";

/**
 * 「到账截图识别」开着没有（T-1182）：财务板块开着、且这一项自己显式 true 才算开；没设 / 读不到 / 值非法一律关，默认关。
 * 关着：接口 /api/receipt-ocr 回 404，记回款处没有入口。不看日期。
 */
export const 到账截图开着 = (): boolean => 财务板块开着() && 新功能开着(能力表.到账截图);
