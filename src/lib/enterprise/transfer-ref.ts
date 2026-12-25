/** 转让框用的两个小算法（T-1102 返修） */

/** 参考行的「最近跟进」：时间填在以后的不算（还没发生），和客户最近跟进时间同口径。传进来的按时间从新到旧 */
export function 最近一条已发生的<T extends { occurredAt: string | Date }>(们: readonly T[], 现在 = Date.now()): T | null {
  return 们.find((x) => new Date(x.occurredAt).getTime() <= 现在) ?? null;
}

/** 列表页转让原因的草稿键。一位 = `转让:<客户id>`（和详情页同一份）；很多位时键太长，截短后带上整串的指纹，前几位相同的两批不串 */
export function 转让草稿键(ids: readonly string[]): string {
  const 串 = [...ids].sort().join(",");
  if (串.length <= 200) return `转让:${串}`;
  let h = 5381;
  for (let i = 0; i < 串.length; i++) h = (Math.imul(h, 33) ^ 串.charCodeAt(i)) >>> 0;
  return `转让:${串.slice(0, 200)}#${ids.length}.${h.toString(36)}`;
}
