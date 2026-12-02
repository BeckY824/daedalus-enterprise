/**
 * 「重复咨询遇沉睡客户自动分配」独立开关（E-706）：默认关，库里没有这行 = 关；关着时同号再次录入和现在完全一致（并到现负责人）。
 * 做法同「重复咨询到期自动落定」（lead-verify-autosettle.ts）：只有系统管理员能拨，写 Setting + 操作日志。
 */
import { getSetting } from "../settings";

export const 重复咨询沉睡开关key = "enterprise.repeat_sleep_assign.on";

/** 开着没：只有存了 true 才算开 */
export async function 重复咨询沉睡开着(): Promise<boolean> {
  return (await getSetting<boolean>(重复咨询沉睡开关key)) === true;
}
