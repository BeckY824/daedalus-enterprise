/**
 * 客户页顶「交接待确认」聚合条的数（UI-1208e A1 修：原来离职交接各批次按 0 位算、总数偏小）。
 * 纯函数：每笔交接涉及的客户数 = 点名交的客户数（客户总数）；离职交接「全部」不点名时看 个数.客户（离职段那句同源）；
 * 总数 = 所有待确认交接（等我确认 + 我发起、还待确认的，含离职交接各批次）逐笔累加，不去重（同一位客户不会同时在两笔待确认里：服务端交接中拦重）。
 */
export type 交接计数行 = { kind: string; 客户总数: number; 个数?: Record<string, number> };

export function 一笔涉及客户数(h: 交接计数行): number {
  if (h.客户总数 > 0) return h.客户总数;
  return h.kind === "离职" ? Math.max(0, h.个数?.["客户"] ?? 0) : 0;
}

export function 交接涉及客户总数(行们: readonly 交接计数行[]): number {
  return 行们.reduce((n, h) => n + 一笔涉及客户数(h), 0);
}
