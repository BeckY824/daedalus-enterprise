import type { 背调价目 } from "./actions";

/**
 * 背调模式下按发送（Enter / 点钮）去向：价目还没取回来（null）= 排队等，价目回来再发，不静默吞；
 * 回来可用且次数够 = 发；回来不可用 / 次数不够 = 不发（原因由输入框下面的价目那句写）。
 * 次数够的判法同 Composer 的「背调能发」：还剩不限（null）或 ≥ 每次扣的次数
 */
export function 背调发送去向(价: Awaited<ReturnType<typeof 背调价目>> | null): "等价目" | "发" | "不发" {
  if (!价) return "等价目";
  return 价.可用 && (价.还剩 == null || 价.还剩 >= 价.扣次) ? "发" : "不发";
}
