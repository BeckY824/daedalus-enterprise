/**
 * 项目「签约日期」（188 / T-0431）：「这一单算哪天」全系统只有这一个出口。
 * 取法：有签约日期 = 签约日期；没有 = 第一次进订单那天（照旧）。
 * 业绩、业绩榜、数据页转订单、首页本月赢单、渠道成交额、首页 AI 的签约问数都从这里取；回收、提成触发、通知、停留天数这类过程计时不走这里。
 * 纯函数，不连库。签约日期存「那天北京 00:00」的时刻，按北京日读。
 */
import type { Prisma } from "@/generated/prisma";
import { beijingDay } from "@/lib/business-clock";

/** 这一单算哪天：有签约日期用它，没有退回第一次进订单的时刻 */
export const 算哪天 = (签约日期: Date | null | undefined, 进订单: Date): Date => 签约日期 ?? 进订单;

/** 留痕里取「进订单」那一条：把 at 换成「算哪天」，其余不动（一个项目只数一次由调用方照旧去重） */
export function 按签约日落<T extends { at: Date; project: { signDate?: Date | null } }>(l: T): T {
  const 日 = l.project.signDate;
  return 日 ? { ...l, at: 日 } : l;
}

/**
 * 「商机→订单」留痕里算哪天落在这一段的条件：有签约日期的看签约日期，没有的看留痕时刻。
 * 签约段：有签约日期的另给一段（起算日只截签约日期，没填的照旧按留痕时刻，上线当天数不变）。
 * 用法：where: { kind: "node", fromPhase: "商机", toPhase: "订单", AND: [订单落段(段)] }，查出来再过 按签约日落
 */
export function 订单落段(段: Prisma.DateTimeFilter, 签约段: Prisma.DateTimeFilter = 段): Prisma.ProjectNodeLogWhereInput {
  return { OR: [{ project: { signDate: { not: null, ...签约段 } } }, { project: { signDate: null }, at: 段 }] };
}

/** 项目上的「算哪天」落在这一段的条件（首页本月赢单名单用，要和 订单落段 同一个答案） */
export const 项目订单落段 = (段: Prisma.DateTimeFilter): Prisma.ProjectWhereInput => ({
  logs: { some: { kind: "node", fromPhase: "商机", toPhase: "订单", ...订单落段(段) } },
});

export const 签约日期未来话 = "签约日期不能填未来的日子";
export const 签约日期格式话 = "签约日期要写成年-月-日";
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
