/** 发票表单交上来的几格怎么认（从 proof-db.ts 搬出，守行数）：没带、认不出的都当没有 */
import { 事务里读 } from "@/lib/pack-read";
import type { 只读库 } from "@/lib/pack-db";
import { 订单取消了 } from "@/lib/project/finance-board/states";
export const 核对标记of = (x: unknown): unknown => (x as { crossChecked?: unknown } | null | undefined)?.crossChecked;
export const 照记过 = (x: unknown) => (x as { redChecked?: unknown } | null)?.redChecked === true;

/** 这张单取消了没有（开票前问一句用） */
export async function 单取消了(tx: 只读库<"project">, id: string): Promise<boolean> {
  const 单 = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id }, select: { result: true, exceptionCategoryId: true } });
  return !!单 && 订单取消了(单);
}
/** 取消和红字两件都要问的合成一句：照记 只点一次（T-1880） */
export const 开票问话 = (取消了: boolean, 红字: string): string => [取消了 ? "订单已取消，这张票先别开。确实要开，点「照记」。" : "", 红字].filter(Boolean).join(" ");
