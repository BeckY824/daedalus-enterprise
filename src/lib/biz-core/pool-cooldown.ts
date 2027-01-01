/**
 * 原负责人 90 天冷却（E-978 第 5 条）：原负责人放进公海 / 被系统收回的客户和项目，进公海当天起 90 天内照旧看不到、领不回；
 * 满 90 天后他自己能领回、也看得到。按北京自然日、含端点：进公海那天算第 0 天，第 89 天还拦、第 90 天当天放行（同 M-公海-41）。
 * 导入改负责人 / 导入放进公海不记原负责人（enterprise-import/apply.ts 写 poolPrevOwnerId = null），不受冷却限制。
 * 时钟一律传进来（默认现在），不写死日期；生效只靠这一份判定，没有定时任务。
 */
import { beijingDay } from "@/lib/business-clock";

export const 原负责人冷却天数 = 90;
const 一天 = 86400000;

/** 北京自然日 YYYY-MM-DD 的天序号（只用来做天数差，不涉及时区夏令时） */
function 天序号(at: Date): number {
  return Date.parse(`${beijingDay(at)}T00:00:00Z`) / 一天;
}

/** 进公海时刻 at 在 现在 这一刻是否还在冷却里（拦）。at 为空（没记时刻）按还在冷却算，保持原先的拦 */
export function 还在冷却(at: Date | null | undefined, 现在: Date = new Date(), 天数: number | null = 原负责人冷却天数): boolean {
  if (!at || 天数 === null) return true; // null = 永久
  return 冷却剩余天数(at, 现在, 天数) > 0;
}

/** 还要几天（北京自然日）；<= 0 = 已满。冷却挡（return-cooldown.ts）的剩余天数也用它 */
export function 冷却剩余天数(at: Date, 现在: Date, 天数: number): number {
  return 天数 - (天序号(现在) - 天序号(at));
}

/**
 * 查询用的起点：进公海时刻 >= 起点 的还在冷却（拦），< 起点 的已满 90 天（放行）。
 * = 现在所在北京自然日 0 点 往前推 (90 - 1) 天
 */
export function 冷却起点(现在: Date = new Date(), 天数: number | null = 原负责人冷却天数): Date {
  if (天数 === null) return new Date(0); // 永久：什么时候进的公海都拦
  return new Date(Math.max(0, (天序号(现在) - (天数 - 1)) * 一天 - 8 * 3600000)); // 天数很大时钳到 0，不出无效日期
}
