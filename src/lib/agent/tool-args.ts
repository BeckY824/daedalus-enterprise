/**
 * 工具参数：JSON 解析，解出来不是对象的（无参工具时有的中转站给 `null`、给数组）一律当空对象。
 * 原来 null 直接往下走，第一次读字段就抛，整个问题崩成一句英文（第二轮 AI）。解析失败照旧抛给调用方
 */
export function 解参数(raw: string | null | undefined): Record<string, unknown> {
  const v = JSON.parse(raw || "{}") as unknown;
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}
