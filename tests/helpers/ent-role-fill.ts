/**
 * 企业版里没有业务角色的账号一律只读。只造了 User 的用例，造完人调一次，给还没有的补上：
 * 管理员补总管理（系统管理员只读，写不了数据），其余补销售。要别的角色的自己先建 entMember，这里不改已有的。
 */
import { prisma } from "@/lib/prisma";

export async function 补业务角色(): Promise<void> {
  const 有 = new Set((await prisma.entMember.findMany({ select: { userId: true } })).map((m) => m.userId));
  const 缺 = (await prisma.user.findMany({ select: { id: true, role: true } })).filter((u) => !有.has(u.id));
  if (缺.length) await prisma.entMember.createMany({ data: 缺.map((u) => ({ userId: u.id, bizRole: u.role === "ADMIN" ? "director" : "sales" })) });
}
