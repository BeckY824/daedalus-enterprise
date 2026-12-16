/**
 * 联系人主客户的挂靠行（ContactCustomer）：企业版每位联系人在他的主客户上都要有一行
 * （客户页联系人卡片、联系人页、查重都按挂靠表 + 主客户列；启动时的「联系人挂靠回填」只是兜底，不是正路）。
 * 新建联系人的每个入口都在创建它的同一个事务里调这一句；已有这一行就不动（幂等）。团队版没有挂靠表的用法，什么都不做。
 * 守卫：tests/contact-main-link-guard.test.ts，新增 contact.create 入口漏写会红。
 */
import type { Prisma } from "@/generated/prisma";
import { 联系人挂靠开着 } from "./switch";

export async function 记主客户挂靠(tx: Pick<Prisma.TransactionClient, "contactCustomer">, contactId: string, customerId: string): Promise<void> {
  if (!联系人挂靠开着()) return;
  await tx.contactCustomer.upsert({ where: { contactId_customerId: { contactId, customerId } }, create: { contactId, customerId }, update: {} });
}
