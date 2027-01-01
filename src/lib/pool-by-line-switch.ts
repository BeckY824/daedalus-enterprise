/**
 * 「公海按业务线」独立开关（P-公海-21 / P-公海-33，用户 12-06）：默认关，库里没有这行 = 关；关着时全局搜索、首页 AI 的行为与没有这个开关之前完全一致。
 * 开着时：别线公海客户在全局搜索只给客户名（联系人名、职位、号码都不出）。
 * 做法同「重复咨询沉睡自动分配」开关：只有系统管理员能拨，写 Setting + 操作日志。只靠设置值，不看日期。
 */
import { getSetting } from "@/lib/settings";

export const 公海按线开关key = "enterprise.pool_by_line.on";

/** 开着没：只有存了 true 才算开 */
export async function 公海按线开着(): Promise<boolean> {
  return (await getSetting<boolean>(公海按线开关key)) === true;
}
