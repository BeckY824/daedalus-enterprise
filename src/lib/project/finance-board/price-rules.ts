/** 建议成交价的纯规则（T-1056）：谁能看、比价怎么算。不碰库 */
import { 能办 } from "@/lib/enterprise/finance-people";
import type { 谁 } from "@/lib/enterprise/permissions";
import type { 组织 } from "@/lib/enterprise/org-core";

/** 只有负责人（项目不在公海）、财务、系统管理员。销售管理、条线总管理、直属上级一律看不到 */
export const 能看建议价 = (me: 谁, p: { ownerId: string; pooledAt?: Date | null }, org: 组织 | null): boolean =>
  (me.id === p.ownerId && !p.pooledAt) || 能办("财务", me, org);

export type 低价办法 = "附同意可继续" | "一律不能低于";
export type 比价步 = "填预计金额" | "签合同";

export const 币种不同话 = "币种不同，没有比";
export const 要附同意话 = "低于建议成交价：先写原因、附上定价人同意的截图，才能继续";
export const 不能低于话 = "低于建议成交价，现在的设置是一律不能低于";

export type 建议价 = { price: number; currency: string; priceAt: Date | null };
export type 同意记录 = { price: number | null; currency: string | null; dealAmount: number | null; createdAt: Date };
export type 比价结果 = { 结果: "不用比" | "不低" | "币种不同" | "已附同意" } | { 结果: "低"; 拦: string; 可附: boolean };

const 分 = (n: number) => Math.round(n * 100);

/** 附过、价没改过、这次不低于那次同意的价 = 不用再附 */
export function 比价(价: 建议价 | null, 成交: { amount: number | null | undefined; currency: string }, 同意们: readonly 同意记录[], 办法: 低价办法): 比价结果 {
  if (!价 || 成交.amount == null) return { 结果: "不用比" };
  if (成交.currency !== 价.currency) return { 结果: "币种不同" };
  const 数 = 分(成交.amount);
  if (数 >= 分(价.price)) return { 结果: "不低" };
  if (办法 === "一律不能低于") return { 结果: "低", 拦: 不能低于话, 可附: false };
  const 过 = 同意们.some((r) => r.price === 价.price && r.currency === 价.currency
    && (!价.priceAt || r.createdAt >= 价.priceAt) && r.dealAmount != null && 数 >= 分(r.dealAmount));
  return 过 ? { 结果: "已附同意" } : { 结果: "低", 拦: 要附同意话, 可附: true };
}
