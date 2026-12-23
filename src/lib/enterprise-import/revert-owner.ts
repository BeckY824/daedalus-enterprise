/** 撤回导入时，项目要不要跟着客户一起留下（从 revert.ts 搬出） */
import type { Prisma } from "@/generated/prisma";
import type { 值表 } from "./values";

type Tx = Prisma.TransactionClient;

/** 记账那几格存的 JSON，空的、坏的给缺省 */
export function 解<T>(s: string | null | undefined, 缺: T): T {
  if (!s) return 缺;
  try {
    return JSON.parse(s) as T;
  } catch {
    return 缺;
  }
}

/** 项目所属客户在这一批里换过负责人、撤回要换回别人：没换过（或这批里没有这位客户的行）就不会因移交留下，项目照旧撤（T-0933） */
export async function 客户这批要换回负责人(tx: Tx, 批次Id: string, 项目Id: string): Promise<boolean> {
  const p = await tx.project.findUnique({ where: { id: 项目Id }, select: { customerId: true, customer: { select: { salesOwnerId: true } } } });
  if (!p?.customerId) return false;
  const 行们 = await tx.entImportRow.findMany({ where: { batchId: 批次Id, entity: "customer", targetId: p.customerId, kind: "update" }, select: { before: true, written: true } });
  return 行们.some((r) => {
    const 原 = 解<值表>(r.before, {});
    return "salesOwnerId" in 原 && "salesOwnerId" in 解<值表>(r.written, {}) && 原.salesOwnerId !== p.customer?.salesOwnerId;
  });
}
