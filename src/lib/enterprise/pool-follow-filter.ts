import { dayjs } from "@/lib/utils";
import { 创建时间段 } from "@/lib/custom-date-range";

/**
 * 公海页「最后一条跟进时间」筛选（E-679 阶段 3）：读 Customer.lastFollowAt（客户行的「最后跟进」）。
 * 地址栏两种写法，互不叠加（快选优先）：
 *   follow=7 / 30 / 90 / over90 / over180 / none     快选档
 *   followFrom / followTo                              自定义起止日，北京日，两头都算，可只填一头（同 custom-date-range.ts 创建时间段）
 * 北京日：「N 天内」= 今天往前数 N 个北京日（含今天）零点起；「超过 N 天没动」= 不在「N 天内」里、且有过跟进（空值只归「从没跟进」）。
 * 范围是毫秒（库里 lastFollowAt 存整数毫秒），服务端 SQL 和内存筛排（项目行）共用这一份
 */
export const 跟进档们 = ["7", "30", "90", "over90", "over180", "none"] as const;
export type 跟进档 = (typeof 跟进档们)[number];
export const 跟进档叫法: Record<跟进档, string> = { "7": "7 天内", "30": "30 天内", "90": "90 天内", over90: "超过 90 天没动", over180: "超过半年没动", none: "从没跟进" };

export const 是跟进档 = (v: unknown): v is 跟进档 => typeof v === "string" && (跟进档们 as readonly string[]).includes(v);

/** 起 / 止都含；从没 = 只要 lastFollowAt 为空；没有任何条件 = null */
export type 跟进范围 = { 起?: number; 止?: number; 从没?: boolean };

export type 跟进筛入 = { 跟进档?: string; 跟进起?: string; 跟进止?: string };

export function 跟进范围算(sp: 跟进筛入, 现在 = dayjs()): 跟进范围 | null {
  const 档 = sp.跟进档;
  if (是跟进档(档)) {
    if (档 === "none") return { 从没: true };
    const 天 = 档 === "over90" ? 90 : 档 === "over180" ? 180 : Number(档);
    const 起 = 现在.startOf("day").subtract(天 - 1, "day").valueOf();
    return 档.startsWith("over") ? { 止: 起 - 1 } : { 起 };
  }
  const 段 = 创建时间段(sp.跟进起, sp.跟进止);
  if (!段) return null;
  return { ...(段.gte ? { 起: 段.gte.getTime() } : {}), ...(段.lte ? { 止: 段.lte.getTime() } : {}) };
}

/** 内存里比一行的最后跟进（ISO 文本 / 空）：项目行走 筛排 用 */
export function 跟进中(范围: 跟进范围, 最后跟进: string | null): boolean {
  if (范围.从没) return !最后跟进;
  if (!最后跟进) return false;
  const t = new Date(最后跟进).getTime();
  return (范围.起 === undefined || t >= 范围.起) && (范围.止 === undefined || t <= 范围.止);
}
