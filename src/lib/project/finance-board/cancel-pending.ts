/** 等财务确认的普通单取消（T-1056）：规则在 cancel-rule.mjs，这里只接库和启用时间。回收站里的不算 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 启用时间 } from "./settings";
import { 待核取消SQL, 挑待核取消 } from "./cancel-rule.mjs";

type 行 = { id: string; deletedAt: unknown; cancelledAt: unknown; closedAt: unknown; loggedAt: unknown };

/** 事务里调要传 tx。给了 projectId 只看这一单 */
export async function 待核取消们(tx?: Prisma.TransactionClient, projectId?: string): Promise<string[]> {
  const 起 = await 启用时间(tx);
  if (!起) return [];
  const 库 = tx ?? prisma;
  const 行们 = projectId === undefined
    ? await 库.$queryRawUnsafe<行[]>(待核取消SQL)
    : await 库.$queryRawUnsafe<行[]>(`${待核取消SQL} AND p."id" = ?`, projectId);
  return 挑待核取消(行们, 起).filter((r) => r.deletedAt == null).map((r) => r.id);
}
export const 是待核取消 = async (projectId: string, tx?: Prisma.TransactionClient): Promise<boolean> => (await 待核取消们(tx, projectId)).length > 0;
