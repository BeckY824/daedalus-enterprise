import { 号码藏着 } from "@/lib/search-keyword";

/** 旧页面带回的条件里有电话类筛选、而电话已经对他藏着时，各入口回的那句话 */
export const 筛选变了话 = "筛选条件变了，请刷新";

/**
 * 旧页面带回来的条件里有电话类筛选（手机号、更多筛选里的「联系电话 有 / 无」），而电话字段现在对他藏着（T-0805，同 customers/query.ts 认得的条件）：
 * 条件不生效，照剩下的做会接出没筛过的行，调用方要整个拒绝。没带这类条件不查权限
 */
export async function 电话筛选失效(条件: { phone?: unknown; xf?: unknown }, userId: string): Promise<boolean> {
  const 有 = (typeof 条件.phone === "string" && !!条件.phone.trim()) || (typeof 条件.xf === "string" && /(^|;)hasphone:/.test(条件.xf));
  return 有 && (await 号码藏着(userId));
}
