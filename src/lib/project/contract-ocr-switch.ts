import { 新功能开着, 能力表 } from "@/lib/capability";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";

/**
 * 「合同自动识别」开着没有：财务板块开着、且这一项自己显式 true 才算开；没设 / 读不到 / 值非法一律关，默认关。
 * 关着：接口 /api/contract/ocr 回 404。不看日期。
 */
export const 合同识别开着 = (): boolean => 财务板块开着() && 新功能开着(能力表.合同识别);
