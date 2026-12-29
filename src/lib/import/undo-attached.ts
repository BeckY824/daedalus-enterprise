/**
 * 普通导入撤销：这一批新建的客户，导入之后有人在别的表上补过东西的不删（T-1603），原因和归档导入撤回说同一套话。
 * 一次进一批客户编号，每张表按段各查一次，不随行数一行一查；返回 编号 → 原因，没在里面 = 没人补过。
 * 传 tx 就在那笔事务里查（删之前的复判）。沟通、合同、任务、计划、项目、推荐归属、另加的联系人、主表改过由 undo-batch.ts 自己判，这里不重复
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 补过话 } from "@/lib/enterprise-import/revert-attached";
import { 是写过的, 联系人加过号话, 联系人关联项目话, 联系人挂别家话 } from "@/lib/enterprise-import/revert-contact";

export async function 导入后补过(客户们: readonly string[], db: Prisma.TransactionClient = prisma as unknown as Prisma.TransactionClient): Promise<Map<string, string>> {
  const 出 = new Map<string, string>();
  const 记 = (id: string | null | undefined, 话: string) => { if (id && !出.has(id)) 出.set(id, 话); };

  for (const r of await 分段查(客户们, (段) => db.entCustomerBilling.findMany({ where: { customerId: { in: 段 } }, select: { customerId: true } }))) 记(r.customerId, 补过话.抬头);
  for (const r of await 分段查(客户们, (段) => db.entCustomerLink.findMany({ where: { customerId: { in: 段 } }, select: { customerId: true } }))) 记(r.customerId, 补过话.客户关联);
  for (const r of await 分段查(客户们, (段) => db.entCustomerLink.findMany({ where: { otherId: { in: 段 } }, select: { otherId: true } }))) 记(r.otherId, 补过话.客户关联);
  for (const r of await 分段查(客户们, (段) => db.entCustomerResearch.findMany({ where: { customerId: { in: 段 } }, select: { customerId: true } }))) 记(r.customerId, 补过话.背调);
  // 主客户那一行导入自己会写，只认主客户是别家的
  for (const r of await 分段查(客户们, (段) => db.contactCustomer.findMany({ where: { customerId: { in: 段 } }, select: { customerId: true, contact: { select: { customerId: true } } } }))) if (r.contact.customerId !== r.customerId) 记(r.customerId, 补过话.别家联系人);
  for (const r of await 分段查(客户们, (段) => db.projectCustomer.findMany({ where: { customerId: { in: 段 } }, select: { customerId: true } }))) 记(r.customerId, 补过话.别的项目);

  const 联系人们 = new Map((await 分段查(客户们, (段) => db.contact.findMany({ where: { customerId: { in: 段 } }, select: { id: true, customerId: true, phone: true, email: true, wechat: true } }))).map((p) => [p.id, p]));
  if (!联系人们.size) return 出;
  const 人们 = [...联系人们.keys()];
  const 记人 = (id: string | null, 话: string) => 记(联系人们.get(id ?? "")?.customerId, 话);
  for (const r of await 分段查(人们, (段) => db.attachment.findMany({ where: { contactId: { in: 段 } }, select: { contactId: true } }))) 记人(r.contactId, 补过话.名片);
  for (const r of await 分段查(人们, (段) => db.project.findMany({ where: { brokerContactId: { in: 段 } }, select: { brokerContactId: true } }))) 记人(r.brokerContactId, 补过话.中间人);
  for (const r of await 分段查(人们, (段) => db.projectContact.findMany({ where: { contactId: { in: 段 } }, select: { contactId: true } }))) 记人(r.contactId, 联系人关联项目话);
  // 主客户那一行导入自己会写，挂在别家的才是人挂的：删客户会连带删掉他，别家那边也就没了
  for (const r of await 分段查(人们, (段) => db.contactCustomer.findMany({ where: { contactId: { in: 段 } }, select: { contactId: true, customerId: true } }))) if (联系人们.get(r.contactId)?.customerId !== r.customerId) 记人(r.contactId, 联系人挂别家话);
  // 导入给他记进子表的只有主表上那个号；对不上主表的就是后来加的
  for (const r of await 分段查(人们, (段) => db.contactMethod.findMany({ where: { contactId: { in: 段 } }, select: { contactId: true, kind: true, value: true, numberKey: true } }))) {
    const 人 = 联系人们.get(r.contactId ?? "");
    if (人 && !是写过的(r, { phone: 人.phone, email: 人.email, wechat: 人.wechat })) 记(人.customerId, 联系人加过号话);
  }
  return 出;
}
