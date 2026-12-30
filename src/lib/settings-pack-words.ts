/** 底座页面要用、原来长在包里的纯常量和纯函数（解耦，T-1707）。键名一个字不能变；原文件照旧转出 */
import { dayjs } from "@/lib/utils";

export const 到期提前天数键 = "enterprise.finance_due_ahead_days";
export const 催验收天数键 = "enterprise.finance_accept_days";
export const 飞书推送开关键 = "entFeishuPush";

/** 年-月-日 → 几月几日（空 / 写法不对 → 空串） */
export function 月日(day: string | null | undefined): string {
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return "";
  const d = dayjs(day);
  return d.isValid() ? `${d.month() + 1} 月 ${d.date()} 日` : "";
}
