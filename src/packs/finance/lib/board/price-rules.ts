/** 参考底价的纯规则（T-1056）：谁能看、比价怎么算。不碰库 */
import { 能办 } from "@/lib/enterprise/finance-people";
import { 在财务名单, 可标已开票的人, 能进开票名单 } from "@/lib/enterprise/permissions";
import type { 谁 } from "@/lib/enterprise/permissions";
import type { 组织 } from "@/lib/project-core/org-core";
import { 币种不同话, 要附同意话, 不能低于话, 没设财务话 } from "@/lib/project/finance-board/price-words";

export { 币种不同话, 要附同意话, 不能低于话, 没设财务话 };

/** 只有负责人（项目不在公海）、财务、系统管理员。销售管理、条线总管理、直属上级一律看不到 */
export const 能看建议价 = (me: 谁, p: { ownerId: string; pooledAt?: Date | null }, org: 组织 | null): boolean =>
  (me.id === p.ownerId && !p.pooledAt) || 能办("财务", me, org);

/** 能填能改参考底价：只认财务名单里的人，系统管理员不代填（E-1630「只能财务进行填写」）。只管这一格，别处仍用 能办("财务") */
export const 能填参考底价 = (me: 谁, org: 组织 | null): boolean => 能办("财务", me, org) && 在财务名单(me.id, org);
/** 和发通知同一份名单（财务名单们）：名单里只剩收不到通知的人（如设了「只看某人」）也算没设 */
export const 没设财务 = (org: 组织 | null): boolean => !可标已开票的人(org).some((id) => 能进开票名单(id, org));

export type 低价办法 = "附同意可继续" | "一律不能低于";
export type 比价步 = "填预计金额" | "签合同";

export type 建议价 = { price: number; currency: string; priceAt: Date | null };
export type 同意记录 = { price: number | null; currency: string | null; dealAmount: number | null; createdAt: Date };
export type 比价结果 = { 结果: "不用比" | "不低" | "已附同意" } | { 结果: "币种不同" } | { 结果: "低"; 拦: string; 可附: boolean };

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
