/**
 * E-821（12-04）：教练兼别的角色（兼教练）的电话打码——「教练电话藏」只在别的角色没给看这位客户时生效。
 * 别的角色给得到的客户 = 把教练摘掉后他能看的：组织范围（自己 + 实线下属 + 虚线下属等）名下的、自己参与（项目组员名单里，
 * 同 visibility.ts 组员客户编号）的项目挂着的、自己负责的项目挂着的客户。这些客户的号码（客户、联系人、WhatsApp、联系方式子表）进放行集合，
 * 号码脱敏器 对集合内的号码照别的角色的字段权限走，集合外的照教练打码。纯教练、没兼教练的人返回 null（不走这里）。
 * 按号码值放行（不是按客户行）：同号码挂在别的客户上也会放行（他本来就在自己的客户上见过这个号）。
 */
import { 分片 } from "@/lib/sql-chunk";
import { prisma } from "@/lib/prisma";
import { 是兼教练们 } from "@/lib/sync/dept-policy";
import type { 组织 } from "./org-core";

/** 把教练摘掉的组织（只改这个人的角色们） */
export function 去教练(org: 组织, id: string): 组织 {
  const m = org.成员.get(id);
  if (!m) return org;
  const 成员 = new Map(org.成员);
  成员.set(id, { ...m, 角色们: m.角色们.filter((r) => r !== "coach") });
  return { ...org, 成员 };
}

export async function 兼教练可见号码(id: string | null | undefined): Promise<Set<string> | null> {
  if (!id) return null;
  const { 读组织 } = await import("./org");
  const org = await 读组织();
  const 们 = org.成员.get(id)?.角色们;
  if (!们 || !是兼教练们(们)) return null;
  const { 组织范围of, 组员客户编号 } = await import("./visibility");
  const 范围 = 组织范围of(去教练(org, id), null, id);
  const 人们 = 范围 ? (范围.读 ?? 范围.写) : [...org.成员.keys()];
  const 写 = 范围 ? 范围.写 : 人们;
  const 编号 = new Set<string>(await 组员客户编号(prisma as never, [id]));
  for (const 段 of 分片(人们)) {
    for (const c of await prisma.customer.findMany({ where: { salesOwnerId: { in: 段 } }, select: { id: true } })) 编号.add(c.id);
  }
  for (const 段 of 分片(写)) {
    for (const p of await prisma.project.findMany({ where: { ownerId: { in: 段 }, deletedAt: null }, select: { customerId: true } })) 编号.add(p.customerId);
  }
  const 号 = new Set<string>();
  const 加 = (v: string | null | undefined) => { if (v) 号.add(v); };
  for (const 段 of 分片([...编号])) {
    for (const c of await prisma.customer.findMany({ where: { id: { in: 段 } }, select: { phone: true } })) 加(c.phone);
    for (const c of await prisma.contact.findMany({ where: { customerId: { in: 段 } }, select: { phone: true } })) 加(c.phone);
    for (const c of await prisma.customerExtra.findMany({ where: { customerId: { in: 段 } }, select: { whatsapp: true } })) 加(c.whatsapp);
    for (const c of await prisma.contactMethod.findMany({ where: { customerId: { in: 段 } }, select: { value: true } })) 加(c.value);
  }
  return 号;
}
