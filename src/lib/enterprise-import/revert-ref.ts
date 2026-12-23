/** 撤回 / 恢复时对照行（EntExternalRef）怎么比、怎么退（从 revert.ts 搬出） */
import type { Prisma } from "@/generated/prisma";

type Tx = Prisma.TransactionClient;
type 引用行 = Prisma.EntExternalRefGetPayload<object>;

export const 对照数据 = (r: 引用行) => ({ targetId: r.targetId, fingerprint: r.fingerprint, written: r.written, raw: r.raw, batchId: r.batchId });

/** 恢复前：对照行还是撤回时退回去的那一份（撤回之后没再同步、没再处理冲突）；当时没有的现在也得没有 */
export function 对照没动(现: 引用行 | null, 原: 引用行 | null): boolean {
  if (!原) return !现;
  return !!现 && 现.fingerprint === 原.fingerprint && 现.batchId === 原.batchId && 现.targetId === 原.targetId;
}

/** 撤回时对照行退回去：写之前有的退回那一份，没有的删掉 */
export async function 退对照(tx: Tx, ref: 引用行, 原对照: 引用行 | null): Promise<void> {
  if (原对照) await tx.entExternalRef.update({ where: { id: ref.id }, data: 对照数据(原对照) });
  else await tx.entExternalRef.delete({ where: { id: ref.id } });
}
