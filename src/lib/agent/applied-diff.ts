import { prisma } from "../prisma";
import { 现值表, 现值选取 } from "./current-values";

/** 改档案前后各取一次库里的值（不打码，只在服务端比）：回执和日志只列真变了的格（T-1497） */
export async function 库里值(customerId: string): Promise<Record<string, string>> {
  const r = await prisma.customer.findUnique({ where: { id: customerId }, select: 现值选取 });
  return r ? 现值表(r) : {};
}

export const 真变了的 = <T extends { field: string }>(changes: readonly T[], 前: Record<string, string>, 后: Record<string, string>): T[] =>
  changes.filter((c) => !(c.field in 后) || 前[c.field] !== 后[c.field]);

export const 没变话 = "和库里现在一样，没有写";
