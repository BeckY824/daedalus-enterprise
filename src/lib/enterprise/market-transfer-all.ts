/** 整批是不是市场转销售（P-转-17）。和 market-transfer 分开：这里要读库 */
import { prisma } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 权限组织 } from "@/lib/biz-core/org";
import { 算市场转客户 } from "./market-transfer";

/**
 * 这批要换人的客户全在市场成员手里、接手人是销售（P-转-17）：不走确认，当场转、只通知。看客户负责人，不看谁点的。
 * 批量转让（assignSalesOwner）和单条换负责人（编辑页 saveCustomer、就地改 patchCustomer）共用这一份
 */
export async function 都是市场转销售(ids: string[], 接手人: string): Promise<boolean> {
  const org = await 权限组织();
  if (!org) return false;
  const 们 = await 分段查(ids, (段) => prisma.customer.findMany({ where: { id: { in: 段 }, salesOwnerId: { not: 接手人 } },
    select: { salesOwnerId: true, pool: { select: { customerId: true } } },
  }));
  return 们.length > 0 && 们.every((c) => 算市场转客户(org, c, 接手人));
}
