import { 号码藏着 } from "@/lib/biz-core/search-keyword";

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

/**
 * 首屏用（刷新后地址上还留着电话类筛选）：电话对他藏着时这些条件本来就不生效，去掉再算，和「再看」交回来的那份（board-more-keep.ts 看板查询串）一致。
 * 不去的话，只负责项目的人那几张卡首屏不算、「再看」又算进来，列总数前后对不上
 */
export async function 去掉失效电话筛选<T extends { phone?: string; xf?: string }>(条件: T, userId: string): Promise<T> {
  if (!(await 电话筛选失效(条件, userId))) return 条件;
  const 留 = (条件.xf ?? "").split(";").filter((x) => x && !x.startsWith("hasphone:")).join(";");
  return { ...条件, phone: undefined, xf: 留 || undefined };
}
