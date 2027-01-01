/** 只认单段 bytes=a-b / a- / -n；不合法的当没带（给整份），超出范围的回 416 */
export function 解析范围(range: string | null, 大小: number): { 起: number; 止: number } | "超出" | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec(range?.trim() ?? "");
  if (!m || (!m[1] && !m[2])) return null;
  let 起: number, 止: number;
  if (!m[1]) { 起 = Math.max(0, 大小 - Number(m[2])); 止 = 大小 - 1; }
  else { 起 = Number(m[1]); 止 = m[2] ? Math.min(Number(m[2]), 大小 - 1) : 大小 - 1; }
  if (起 > 止 || 起 >= 大小) return "超出";
  return { 起, 止 };
}
