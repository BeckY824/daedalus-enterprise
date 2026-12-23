/** 异议页的页签和地址（T-0930）：页签只由地址决定，这里是唯一一份对应关系 */
export type 页签键 = "mine" | "judge" | "all" | "hand" | "special";
type 查询 = Pick<URLSearchParams, "get">;

/** 地址里的月份；没写或乱写是 null（服务端用默认当月） */
export const 月份合法 = (v: unknown): v is string => typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
export function 地址月份(q: 查询): string | null {
  const m = q.get("month");
  return 月份合法(m) ? m : null;
}

/**
 * 地址 → 看哪个页签。没有这个页签（不是系统管理员、已经没有等他裁的）回默认；
 * 只带 ?j= 的提醒开「待我裁定」，裁完了也开，写明「没有等你裁定的异议」
 */
export function 看哪个页签(q: 查询, 有: { 管理员: boolean; 待裁: boolean }): 页签键 {
  const tab = q.get("tab");
  if (有.管理员 && (tab === "special" || tab === "hand" || tab === "all")) return tab;
  if (q.get("j") || (tab === "judge" && (有.管理员 || 有.待裁))) return "judge";
  return "mine";
}

/** 人点了页签之后的地址：tab、month、o、j 都换掉；「我的异议」就是不带 tab */
export function 换页签地址(现: URLSearchParams, k: 页签键, 月: string): string {
  const q = new URLSearchParams(现);
  for (const 参 of ["tab", "month", "o", "j"]) q.delete(参);
  if (k !== "mine") q.set("tab", k);
  if (k === "special") q.set("month", 月);
  const s = q.toString();
  return s ? `/objections?${s}` : "/objections";
}
