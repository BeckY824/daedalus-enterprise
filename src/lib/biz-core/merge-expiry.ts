/** 合并申请（客户、项目两套共用）什么时候到期 */
import { beijingDay } from "@/lib/business-clock";
import { 是工作日 } from "@/lib/biz-core/cn-workday";
import { 在夜里, 推出夜里 } from "@/lib/biz-core/quiet-hours";
import { 加天 } from "@/lib/biz-core/tri-state";

/** 等待期：5 个工作日（E-331 一.1） */
export const 等待工作日 = 5;

/**
 * 到期的那一刻：从发起那天（北京时间的日子）往后数第 5 个工作日的同一时刻，周末、法定节假日不算，调休上班的周末算（E-428 ①，只对新发起的算；已存的 expiresAt 不重算）。
 * 周五 15:00 发起 → 下周五 15:00；周六发起 → 下周五同一时刻
 */
export function 到期时刻(发起: Date, 工作日 = 等待工作日): Date {
  const 起 = beijingDay(发起);
  let k = 0, 数 = 0;
  // 扣法定节假日、调休上班的周末算工作日（cn-workday 节假日表，E-428 ①）；k < 120 只是防表错了死循环
  while (数 < 工作日 && k < 120) { k++; if (是工作日(加天(起, k))) 数++; }
  if (数 < 工作日) console.error(`[合并申请] 数满 ${k} 天仍不够 ${工作日} 个工作日，节假日表可能录错了，按 ${k} 天兜底`);
  return new Date(发起.getTime() + k * 86_400_000);
}
/** 新申请存的到期时刻：算出来落在夜里的推到免打扰结束（E-1786），通知里写的、点同意时判的都是这一刻 */
export const 申请到期 = (发起: Date): Date => 推出夜里(到期时刻(发起));
/** 查库用的「还在等」（状态另外写）和 到期了 同一口径。改之前发起的单子存的可能还是夜里的时刻：夜里先不算到期，和钟上那一遍一致 */
export const 还没到期条件 = (现在: Date): { expiresAt?: { gt: Date } } => (在夜里(现在) ? {} : { expiresAt: { gt: 现在 } });
export const 到期了 = (r: { expiresAt: Date }, 现在: Date) => 现在.getTime() >= r.expiresAt.getTime() && !在夜里(现在);
