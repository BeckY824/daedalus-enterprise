/**
 * 项目「签约日期」（188 / T-0431）：「这一单算哪天」全系统只有这一个出口。
 * 取法：有签约日期 = 签约日期；没有 = 第一次进订单那天（照旧）。
 * 业绩、业绩榜、数据页转订单、首页本月赢单、渠道成交额、首页 AI 的签约问数都从这里取；回收、提成触发、通知、停留天数这类过程计时不走这里。
 * 纯函数，不连库。签约日期存「那天北京 00:00」的时刻，按北京日读。
 */
import type { Prisma } from "@/generated/prisma";
import { 认签约日期 } from "@/lib/project-core/sign-date";

/** 这一单算哪天：有签约日期用它，没有退回第一次进订单的时刻 */
export const 算哪天 = (签约日期: Date | null | undefined, 进订单: Date): Date => 签约日期 ?? 进订单;

/** 留痕里取「进订单」那一条：把 at 换成「算哪天」，其余不动（一个项目只数一次由调用方照旧去重）。线索转商机那条还按它发生那天 */
export function 按签约日落<T extends { at: Date; fromPhase?: string | null; project: { signDate?: Date | null } }>(l: T): T {
  const 日 = l.fromPhase === "线索" ? null : l.project.signDate;
  return 日 ? { ...l, at: 日 } : l;
}

/** 不限时间段时用：项目现在还在订单（订单落段 里已带） */
export const 还在订单 = { project: { phase: "订单" } } satisfies Prisma.ProjectNodeLogWhereInput;

/** 老订单查出来的项目，装成和「商机→订单」留痕同一个形状（at = 签约日期），各取数口径接着往下走同一套去重 / 异常状态 / 起算处理 */
export function 老订单当留痕<P extends { id: string; signDate: Date | null }>(p: P): { at: Date; projectId: string; fromPhase: "商机"; project: P } {
  return { at: p.signDate as Date, projectId: p.id, fromPhase: "商机", project: p };
}
export const 订单清空话 = "订单阶段的签约日期只能改成别的日子，不能清空";
export const 取消推进话 = "没推进：进订单要先填签约日期。再点一次推进，在弹出的框里选好日期就能填并推进";
export const 进订单要签约日期话 = "进订单要先填「签约日期」：打开项目详情填好再推（只填日期，不能是未来）";

/** 手动推进到订单时的签约日期关：项目上没有就看推进弹窗里填的（不能是未来；257：不再要「商机金额」可改，能推进就能填）；要 = false 或项目上已有 = 不用管 */
export function 进订单签约(要: boolean, 已有: Date | null, 输入: unknown, 现在: Date): { error: string } | { 值: Date | null } {
  if (!要 || 已有) return { 值: null };
  const 认 = 认签约日期(输入, 现在);
  if (!认.ok) return { error: 认.error };
  if (!认.值) return { error: 进订单要签约日期话 };
  // 257：推进到订单这一下，能推进的人就能填签约日期（不再要「商机金额」可改）；别处改签约日期（存签约日期）的权限不变
  return { 值: 认.值 };
}
