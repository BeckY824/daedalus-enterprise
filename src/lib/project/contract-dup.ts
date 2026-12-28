/**
 * 合同重复录（T-1392）：同一项目已有同合同号、或同类型同金额同币种的生效合同 → 不写，回给人看「已有哪一份」，人点「照录」才存，不硬拦。
 * 同回款的问法（payment-dup.ts）：在写合同的同一个事务里判；「照录」带回看过的那几份的 id，之后又多出一份就再问一次。
 * 只给过了 能写合同（含能看金额）的人回这句，看不到金额的人走不到这里。
 */
import type { Prisma } from "@/generated/prisma";
import { dayjs } from "../utils";
import { 分段查 } from "../sql-chunk";
import { 合同金额字 } from "./contract-card";

export type 同款合同 = { ids: string[]; 笔: string[] };

export const 同款合同话 = (x: 同款合同) => `这个项目已经有像是一样的合同：${x.笔.join("；")}。`;

export async function 查同款合同(tx: Prisma.TransactionClient, projectId: string, 好: { contractNo: string | null; kind: string; amount: number; currency: string }, 见过: unknown): Promise<同款合同 | null> {
  const 同 = (await tx.entProjectContract.findMany({ where: { projectId, status: "生效" }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }))
    .filter((c) => (!!好.contractNo && c.contractNo === 好.contractNo) || (c.kind === 好.kind && c.amount === 好.amount && c.currency === 好.currency));
  const 看过 = new Set(Array.isArray(见过) ? 见过 : []);
  if (同.every((c) => 看过.has(c.id))) return null;
  const 人 = await 分段查(同.flatMap((c) => (c.createdById ? [c.createdById] : [])), (段) => tx.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }));
  return {
    ids: 同.map((c) => c.id),
    笔: 同.map((c) => `${人.find((u) => u.id === c.createdById)?.name || "（录的人已不在）"} ${dayjs(c.createdAt).format("YYYY-MM-DD HH:mm")} 录的${c.kind}${c.contractNo ? ` ${c.contractNo}` : ""}，${合同金额字(c)} ${c.currency}`),
  };
}
