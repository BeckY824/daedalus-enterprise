/** 外贸单据以 PI 为准（T-1239，E-1652）：结清不查开票、不出发票识别。外贸怎么认同 项目业务线：项目填了按填的，没填按负责人的线 */
import type { Prisma } from "@/generated/prisma";
import { 项目业务线 } from "@/lib/enterprise/assign-line";

export const 外贸不识别话 = "外贸以 PI 为准，请手填";

export async function 外贸项目(db: { project: Pick<Prisma.TransactionClient["project"], "findUnique">; entMember: Pick<Prisma.TransactionClient["entMember"], "findUnique"> }, projectId: string): Promise<boolean> {
  const p = await db.project.findUnique({ where: { id: projectId }, select: { bizLine: true, ownerId: true } });
  if (!p) return false;
  const 员 = await db.entMember.findUnique({ where: { userId: p.ownerId }, select: { line: true } });
  return 项目业务线(p, new Map(员 ? [[p.ownerId, 员]] : [])) === "外贸";
}
