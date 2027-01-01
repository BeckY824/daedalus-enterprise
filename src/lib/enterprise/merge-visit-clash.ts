import type { Prisma } from "@/generated/prisma";

/** B 的来访里挪到 A 会撞唯一键（客户 + 渠道 + 沟通）的那几条：留在原客户不挪（T-1629 壬）。沟通空着的不算撞 */
export async function 撞键来访(tx: Prisma.TransactionClient, A: string, B: string): Promise<string[]> {
  const 选 = { id: true, channelId: true, followUpId: true } as const;
  const 键 = (x: { channelId: string; followUpId: string | null }) => `${x.channelId}:${x.followUpId}`;
  const A有 = new Set((await tx.entChannelVisit.findMany({ where: { customerId: A, followUpId: { not: null } }, select: 选 })).map(键));
  return (await tx.entChannelVisit.findMany({ where: { customerId: B, followUpId: { not: null } }, select: 选 })).filter((x) => A有.has(键(x))).map((x) => x.id);
}
