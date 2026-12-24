import { prisma } from "@/lib/prisma";
import { 有可见范围项, type 谁 } from "./permissions";
import type { 组织 } from "./org-core";

/** 「范围」这一格按人定的两件事：有没有「我可见的」；没有的再看名下是不是一位客户也没有（默认落「我参与的」） */
export async function 范围身份(me: 谁, org: 组织 | null): Promise<{ 有可见项: boolean; 名下空: boolean }> {
  const 有可见项 = 有可见范围项(me, org);
  const 名下空 = !有可见项 && !!org && !(await prisma.customer.findFirst({ where: { salesOwnerId: me.id, pool: { is: null } }, select: { id: true } }));
  return { 有可见项, 名下空 };
}
