/**
 * X³ 数本人跟进时，末尾补复盘页「沟通」那个数：复盘页算「我负责的项目上的沟通，谁记的都算」，X³ 的「我跟进几次」算本人记的，两个数本来就不同。
 * 数和界面同一套函数（复盘沟通of + 沟通有效数），这里不另算。
 */
import { beijingDay } from "@/lib/business-clock";
import { 企业版 } from "@/lib/enterprise/switch";
import { 端口 } from "@/packs/agent-ports";
import { 只算本人句 } from "./follow-mine";
import type { ToolContext } from "./tool-context";

/** from / to 是业务日（YYYY-MM-DD）或时刻；没给 from = 全部时间。只给了 to 的，复盘页选不出这种段，不补 */
export async function 记复盘数(ctx: ToolContext, from?: string | Date | null, to?: string | Date | null): Promise<void> {
  // 只有这一轮确实按本人数过才补：「我这组的跟进」数的是看得到的全部，拿本人项目的数对照是答非所问
  if (!企业版() || !ctx.跟进算的是谁?.has(只算本人句) || (!from && to)) return;
  const 日 = (v: string | Date) => (typeof v === "string" ? v : beijingDay(v));
  const 区间 = from ? { from: 日(from), to: 日(to ?? new Date()) } : undefined;
  const 数 = await 端口.复盘沟通数([ctx.userId], { 段: 区间 ? "custom" : "all", 区间, 每页: 1 });
  const 时段 = 区间 ? `${区间.from} 至 ${区间.to}` : "全部时间";
  if (!数) return void (ctx.跟进复盘 ??= new Set()).add("这家没装看板，看不到复盘页的沟通有效数（不是 0）。");
  (ctx.跟进复盘 ??= new Set()).add(`复盘页「沟通」的算法不同（您负责的项目上的沟通，同事记的也算），${时段}：有效 ${数.有效} · 无效 ${数.无效}。`);
}
