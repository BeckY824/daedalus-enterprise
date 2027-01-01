/**
 * 项目「签约日期」（188 / T-0431）：「这一单算哪天」全系统只有这一个出口。
 * 取法：有签约日期 = 签约日期；没有 = 第一次进订单那天（照旧）。
 * 业绩、业绩榜、数据页转订单、首页本月赢单、渠道成交额、首页 AI 的签约问数都从这里取；回收、提成触发、通知、停留天数这类过程计时不走这里。
 * 纯函数，不连库。签约日期存「那天北京 00:00」的时刻，按北京日读。
 */
import type { Prisma } from "@/generated/prisma";
import { beijingDay } from "@/lib/business-clock";
import { 不进统计 } from "@/lib/project-core/system-created";

/** 这一单算哪天：有签约日期用它，没有退回第一次进订单的时刻 */
export const 算哪天 = (签约日期: Date | null | undefined, 进订单: Date): Date => 签约日期 ?? 进订单;

/** 留痕里取「进订单」那一条：把 at 换成「算哪天」，其余不动（一个项目只数一次由调用方照旧去重）。线索转商机那条还按它发生那天 */
export function 按签约日落<T extends { at: Date; fromPhase?: string | null; project: { signDate?: Date | null } }>(l: T): T {
  const 日 = l.fromPhase === "线索" ? null : l.project.signDate;
  return 日 ? { ...l, at: 日 } : l;
}

/** 不限时间段时用：项目现在还在订单（订单落段 里已带） */
export const 还在订单 = { project: { phase: "订单" } } satisfies Prisma.ProjectNodeLogWhereInput;

/**
 * 「商机→订单」留痕里算哪天落在这一段的条件：有签约日期的看签约日期，没有的看留痕时刻。
 * 签约段：有签约日期的另给一段（起算日只截签约日期，没填的照旧按留痕时刻，上线当天数不变）。
 * 项目现在还在订单才算（T-0219）：历史留存划转能把项目划出订单，划错再划回去的不能还算一单；平常推进出不了订单。
 * 用法：where: { kind: "node", fromPhase: "商机", toPhase: "订单", AND: [订单落段(段)] }，查出来再过 按签约日落
 */
export function 订单落段(段: Prisma.DateTimeFilter, 签约段: Prisma.DateTimeFilter = 段): Prisma.ProjectNodeLogWhereInput {
  return { OR: [{ project: { phase: "订单", signDate: { not: null, ...签约段 } } }, { project: { phase: "订单", signDate: null }, at: 段 }] };
}

/**
 * 老订单（193）：现在在订单阶段、填了签约日期、却没有「商机→订单」留痕（导入时就是订单）的项目，签约日期落在这一段就算。
 * 异常状态、历史分析、仅记录用、历史导入隐藏标记（M-清理-10）照现有「不进统计」规则不放进来；异常状态的金额 / 单数照有留痕的订单一样处理（调用方同一套）。
 * 一个项目只数一次：它没有留痕，不会同时被 订单落段 那条路数到。
 */
export const 老订单落段 = (段: Prisma.DateTimeFilter): Prisma.ProjectWhereInput => ({
  phase: "订单",
  signDate: { not: null, ...段 },
  logs: { none: { kind: "node", fromPhase: "商机", toPhase: "订单" } },
  AND: [...不进统计.AND],
});

/**
 * 「还没填签约日期」的老订单名单条件（210）：在订单阶段、没填签约日期、也没有「商机→订单」留痕。
 * 这几单现在没有算进业绩（业绩只数有留痕的单，或老订单填了签约日期的）；异常状态、历史分析、仅记录用、历史导入隐藏标记照「不进统计」不放进来。
 * 「其中 N 单还没填」的 N 和点开的项目列表走这同一个条件（再各按本人可见范围），两边必然相等。
 */
export const 未填签约日期条件: Prisma.ProjectWhereInput = {
  phase: "订单",
  signDate: null,
  logs: { none: { kind: "node", fromPhase: "商机", toPhase: "订单" } },
  AND: [...不进统计.AND],
};

/** 项目上的「算哪天」落在这一段的条件（首页本月赢单名单用，要和 订单落段 / 老订单落段 同一个答案） */
export const 项目订单落段 = (段: Prisma.DateTimeFilter): Prisma.ProjectWhereInput => ({
  OR: [{ phase: "订单", logs: { some: { kind: "node", fromPhase: "商机", toPhase: "订单", ...订单落段(段) } } }, 老订单落段(段)],
});

/** 老订单查出来的项目，装成和「商机→订单」留痕同一个形状（at = 签约日期），各取数口径接着往下走同一套去重 / 异常状态 / 起算处理 */
export function 老订单当留痕<P extends { id: string; signDate: Date | null }>(p: P): { at: Date; projectId: string; fromPhase: "商机"; project: P } {
  return { at: p.signDate as Date, projectId: p.id, fromPhase: "商机", project: p };
}

export const 签约日期未来话 = "签约日期不能填未来的日子";
export const 签约日期格式话 = "签约日期要写成年-月-日";
export const 订单清空话 = "订单阶段的签约日期只能改成别的日子，不能清空";
export const 取消推进话 = "没推进：进订单要先填签约日期。再点一次推进，在弹出的框里选好日期就能填并推进";
export const 进订单要签约日期话 = "进订单要先填「签约日期」：打开项目详情填好再推（只填日期，不能是未来）";

/** 填的签约日期：空 = 清掉；格式不对 / 未来 = 说原因。「今天」由调用方传（测试注入固定时钟） */
export function 认签约日期(输入: unknown, 现在: Date): { ok: true; 值: Date | null } | { ok: false; error: string } {
  if (输入 === null || 输入 === undefined || (typeof 输入 === "string" && !输入.trim())) return { ok: true, 值: null };
  const 串 = typeof 输入 === "string" ? 输入.trim() : "";
  const 日 = /^\d{4}-\d{2}-\d{2}$/.test(串) ? new Date(`${串}T00:00:00+08:00`) : null;
  if (!日 || Number.isNaN(日.getTime()) || beijingDay(日) !== 串) return { ok: false, error: 签约日期格式话 };
  if (beijingDay(日) > beijingDay(现在)) return { ok: false, error: 签约日期未来话 };
  return { ok: true, 值: 日 };
}

/** 页面上显示的北京日 */
export const 签约日显示 = (d: Date | null | undefined): string | null => (d ? beijingDay(d) : null);

/** 手动推进到订单时的签约日期关：项目上没有就看推进弹窗里填的（不能是未来；257：不再要「商机金额」可改，能推进就能填）；要 = false 或项目上已有 = 不用管 */
export function 进订单签约(要: boolean, 已有: Date | null, 输入: unknown, 现在: Date): { error: string } | { 值: Date | null } {
  if (!要 || 已有) return { 值: null };
  const 认 = 认签约日期(输入, 现在);
  if (!认.ok) return { error: 认.error };
  if (!认.值) return { error: 进订单要签约日期话 };
  // 257：推进到订单这一下，能推进的人就能填签约日期（不再要「商机金额」可改）；别处改签约日期（存签约日期）的权限不变
  return { 值: 认.值 };
}
