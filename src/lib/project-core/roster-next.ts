import { 下一步有效时刻 } from "@/lib/project-core/next-step-time";

/**
 * 客户名单的「下一步」（「本周要跟」页签和右下角圆点看它）：客户上最近一条没做的计划，和该客户名下进行中项目的下一步时间，取最早的一个。
 * 企业版计划多填在项目上（日程页「项目下一步」同一份数据），只看客户计划会让「本周要跟」空着（F-085）。
 * 计划值是日历日或 ISO；项目下一步按有效时刻（老 00:00 = 当天 08:30）。返回给名单的字符串形态与 scheduleValue 一致。
 */
export function 名单下一步(计划值: string | null, 项目下一步们: ReadonlyArray<Date | null | undefined>): string | null {
  const 候选: { 值: string; 刻: number }[] = [];
  if (计划值) {
    const 刻 = new Date(计划值).getTime();
    if (!Number.isNaN(刻)) 候选.push({ 值: 计划值, 刻 });
  }
  for (const d of 项目下一步们) {
    const 有效 = 下一步有效时刻(d);
    if (有效) 候选.push({ 值: 有效.toISOString(), 刻: 有效.getTime() });
  }
  if (!候选.length) return 计划值;
  return 候选.reduce((a, b) => (b.刻 < a.刻 ? b : a)).值;
}
