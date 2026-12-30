/**
 * 订单金额 / 币种只从这里写（T-1056）。服务端专用。
 * 订单确认只对确认时的那个金额和币种有效：写金额、改平台单标记都同时清掉确认的人和时刻，确认订单那一步例外。
 */
import type { Prisma } from "@/generated/prisma";

export const 没确认 = { orderConfirmById: null, orderConfirmAt: null } as const;
/** 财务核过取消的单，不管平台标记还在不在，金额都不能再动 */
export const 已核取消话 = "这一单财务已经核过取消，订单金额和币种不能改；要改请先改回进行中，或找财务";

export function 写订单金额(tx: Pick<Prisma.TransactionClient, "entProjectFinance">, projectId: string, 值: { orderAmount: number; orderCurrency: string }, 确认?: { orderConfirmById: string; orderConfirmAt: Date }) {
  const data = { ...值, ...(确认 ?? 没确认) };
  return tx.entProjectFinance.upsert({ where: { projectId }, create: { projectId, ...data }, update: data });
}
