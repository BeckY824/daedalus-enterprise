/** 从 lib/project/sign-date 拆出来、企业版也要用的那几个：只靠底层，说明见原文件 */
import type { Prisma } from "@/generated/prisma";
import { beijingDay } from "@/lib/business-clock";
import { 不进统计 } from "@/lib/project-core/system-created";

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

export const 签约日期未来话 = "签约日期不能填未来的日子";

export const 签约日期格式话 = "签约日期要写成年-月-日";

/** 填的签约日期：空 = 清掉；格式不对 / 未来 = 说原因。「今天」由调用方传（测试注入固定时钟） */
export export function 认签约日期(输入: unknown, 现在: Date): { ok: true; 值: Date | null } | { ok: false; error: string } {
  if (输入 === null || 输入 === undefined || (typeof 输入 === "string" && !输入.trim())) return { ok: true, 值: null };
  const 串 = typeof 输入 === "string" ? 输入.trim() : "";
  const 日 = /^\d{4}-\d{2}-\d{2}$/.test(串) ? new Date(`${串}T00:00:00+08:00`) : null;
  if (!日 || Number.isNaN(日.getTime()) || beijingDay(日) !== 串) return { ok: false, error: 签约日期格式话 };
  if (beijingDay(日) > beijingDay(现在)) return { ok: false, error: 签约日期未来话 };
  return { ok: true, 值: 日 };
}

/** 页面上显示的北京日 */
export const 签约日显示 = (d: Date | null | undefined): string | null => (d ? beijingDay(d) : null);
