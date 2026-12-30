/** 按某一格归拢成行：「接手人：客户A、客户B」「客户A、客户B：原因」，同一句不重复刷屏 */
export function 归拢<T>(们: readonly T[], 键: (x: T) => string, 名: (x: T) => string, 拼: (键: string, 名们: string) => string): string[] {
  const m = new Map<string, string[]>();
  for (const x of 们) m.set(键(x), [...(m.get(键(x)) ?? []), 名(x)]);
  return [...m].map(([k, ns]) => 拼(k, ns.join("、")));
}
