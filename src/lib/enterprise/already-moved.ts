/**
 * T-1577：客户刚从操作人手里转走（两个窗口、别人先办了），再转时说清办成了什么，不再回「只能转出自己的」。
 * 回 null = 照原来的拒绝话。调用方已经判过「现在不能转」。
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 权限组织 } from "./org";
import { 只看的人, 只读角色 } from "./permissions";

const 一天 = 24 * 3600_000;

export async function 已经转走话(me: Parameters<typeof 只读角色>[0], ids: string[], 现在 = Date.now()): Promise<string | null> {
  if (ids.length !== 1) return null;
  const org = await 权限组织();
  if (只读角色(me, org) || 只看的人(org, me.id)) return null;
  const [id] = ids;
  const [c, 痕] = await 看全部(() => Promise.all([
    prisma.customer.findUnique({ where: { id }, select: { salesOwnerId: true, pool: { select: { customerId: true } } } }),
    // 最近一次从我手里出去的那条；之后又被别人转给第三位的，写现在的负责人
    prisma.customerOwnerLog.findFirst({ where: { customerId: id, fromOwnerId: me.id }, orderBy: { at: "desc" }, select: { toOwnerId: true, at: true } }),
  ]));
  if (!c || !痕 || c.salesOwnerId === me.id || 现在 - 痕.at.getTime() > 一天) return null;
  if (c.pool) return "这位客户已经退回公海了，没再转一次";
  // 又换过人了：按现有可见范围（限定着查）看不到这位客户的，不写现在在谁名下
  const 能说名字 = c.salesOwnerId === 痕.toOwnerId || (await prisma.customer.count({ where: { id } })) > 0;
  const 人 = 能说名字 ? await prisma.user.findUnique({ where: { id: c.salesOwnerId }, select: { name: true, active: true } }) : null;
  return 人?.active ? `这位客户已经转给 ${人.name} 了，没再转一次` : "这位客户已经转走了，没再转一次";
}
