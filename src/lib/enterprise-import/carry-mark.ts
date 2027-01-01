/** 企业版导入：改客户负责人带走了什么，记在导入记录 before 里的那一格（从 apply.ts 搬出来，行为不变） */
import type { 带走的 } from "@/lib/enterprise/carry-over-db";
import type { 值表 } from "./values";

/**
 * 导入改客户负责人时带走了什么（导入记录 before 里 换人带走键 那一格，JSON）：从 = 活原来在谁名下（公海客户是进公海前那位），
 * 到 = 新负责人；带走 = 带走并记下在事务里 记下的那几条（回公海那种只记换人、不带活的是空的）
 */
export type 换人带走 = { 从: string; 到: string; 带走: 带走的 };
/** 导入记录 before 里存 换人带走 的键（带 @ 的不是字段：撤回的 拣 只拣写过的字段，不会把它写回客户） */
export const 换人带走键 = "@换人带走";
export function 读换人带走(before: 值表): 换人带走 | null {
  const v = before[换人带走键];
  if (typeof v !== "string") return null;
  try {
    return JSON.parse(v) as 换人带走;
  } catch {
    return null;
  }
}
