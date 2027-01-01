/**
 * 退款重复登记（T-1310）：同一笔到账已经有一张同金额、等确认的退款单 → 不写，回给人看是哪一张，人点「照记」才存（同 payment-dup.ts 的回款）。
 * 和写入在同一个事务里判。「照记」带回看过的单号：之后又多出一张就再问一次。已确认、退回、撤回、作废的不算。
 */
import { 分段查 } from "@/lib/sql-chunk"; import { 事务里读 } from "@/lib/pack-read";
import { dayjs } from "@/lib/utils";
import { 金额 } from "@/lib/currency";
import { 分, 原到账编号 } from "@/packs/finance/lib/board/money";
import type { 包库型 } from "@/lib/pack-db";

export type 同款退款 = { ids: string[]; 笔: string[] };

export const 同款退款话 = (x: 同款退款) => `这笔到账已经有同样金额的退款单在等财务确认：${x.笔.join("；")}。`;

type 在等单 = { id: string; paymentId: string; amount: number; currency: string; byUserId: string; createdAt: Date };

/** 占 = 这个项目在等确认的退款单 */
export async function 查同款退款(tx: 包库型<"财务">, 占: readonly 在等单[], 好: { paymentId: string; amount: number }, 见过: unknown): Promise<同款退款 | null> {
  const 同 = 占.filter((r) => 原到账编号(r.paymentId) === 原到账编号(好.paymentId) && 分(r.amount) === 分(好.amount));
  const 看过 = new Set(Array.isArray(见过) ? 见过 : []);
  if (同.every((r) => 看过.has(r.id))) return null;
  const 人 = await 分段查(同.map((r) => r.byUserId), (段) => 事务里读("财务", "人员", tx).user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }));
  return {
    ids: 同.map((r) => r.id),
    笔: 同.map((r) => `${人.find((u) => u.id === r.byUserId)?.name || "（登记的人已不在）"} ${dayjs(r.createdAt).format("YYYY-MM-DD HH:mm")} 登记的，${金额(r.amount, r.currency)}`),
  };
}
