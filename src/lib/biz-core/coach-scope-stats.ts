/**
 * 统计按未收窄范围算（E-1220「不收：统计看板」）：设了「带哪些人」的教练，统计汇总（数据页、首页卡、渠道看板、待办计数）仍按没设名单时的范围数，
 * 点进去的明细 / 列表才按名单收窄（点进范围外的出「不在你负责的范围」，见 projects/[id]、customers/[id] 页）。
 * 做法：这一段里企业版范围（visibility.ts）不套教练名单，缓存键另加「统计」后缀，和收窄的那份分开。不包 AI（AI 汇总照旧收窄）。
 */
import { 全进程上下文 } from "@/lib/process-als";

const 上下文 = 全进程上下文<boolean>("统计按未收窄范围算");

/** 这一段里的查询按「没设名单」的范围算（只放开教练名单这一道，别的限定不动） */
export function 统计按未收窄范围算<T>(fn: () => Promise<T>): Promise<T> {
  return 上下文.run(true, async () => await fn());
}

/** 在 统计按未收窄范围算 里临时回到「按名单收窄」算：首页「3 天内回公海」卡数的是客户，点进去的客户列表按名单收窄，卡要和列表条数一致（1215A-16，总控口径） */
export function 按名单收窄算<T>(fn: () => Promise<T>): Promise<T> {
  return 上下文.run(false, async () => await fn());
}

/** 现在是不是在 统计按未收窄范围算 里 */
export const 统计未收窄中 = (): boolean => !!上下文.getStore();

export { 汇总点开的名单 } from "@/lib/biz-core/stats-start-pure";
