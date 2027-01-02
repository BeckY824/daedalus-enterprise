/** 背调价目 动作的回值（actions/research-actions.ts）；写在这里，底层不反过来引动作 */
export type 价目 = { 可用: true; 扣次: number; 还剩: number | null; 模拟: boolean; 每日上限?: number } | { 可用: false; 原因: string };

/**
 * 背调模式下按发送（Enter / 点钮）去向：价目还没取回来（null）= 排队等，价目回来再发，不静默吞；
 * 回来可用且次数够 = 发；回来不可用 / 次数不够 = 不发（原因由输入框下面的价目那句写）。
 * 次数够的判法同 Composer 的「背调能发」：还剩不限（null）或 ≥ 每次扣的次数
 */
export function 背调发送去向(价: 价目 | null): "等价目" | "发" | "不发" {
  if (!价) return "等价目";
  return 价.可用 && (价.还剩 == null || 价.还剩 >= 价.扣次) ? "发" : "不发";
}

/**
 * 价目回来时排着的那一问怎么办：排队的标志只表示「有待发」，发的是输入框里当时的字（排队后改了字就发改后的）；
 * 框里清空了就不发。返回要发的字，null = 不发
 */
export function 排队后要发的字(q: string, 价: 价目 | null): string | null {
  if (!q.trim()) return null;
  return 背调发送去向(价) === "发" ? q : null;
}
