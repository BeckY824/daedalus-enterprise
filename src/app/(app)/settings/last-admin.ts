/** 从 actions.ts 搬出（T-1056，只为它不再变长） */
import { prisma } from "@/lib/prisma";
import { 企业版 } from "@/lib/enterprise/switch";
import { 读组织, 能管设置of, 有人能管设置 } from "@/lib/enterprise/org";

/**
 * 拦住「把最后一个管理员弄没」的操作。
 *
 * 停用自己、或把自己降成销售，在只剩一个管理员时会让整个系统再也没人能管成员、
 * 改角色、做数据转交——只能改库才能救回来。这类操作界面上完全允许，
 * 而且做完当场看不出问题，下次要加人时才发现。
 */
export async function wouldLoseLastAdmin(targetId: string): Promise<boolean> {
  // 企业版只认业务角色（11-03 C4-6）：看的是能管设置的系统管理员（在职、是系统管理员——含设了线带标记的，P-判定-06——没勾「不管设置」），
  // 同组织架构页 org-actions.ts 的「还有总管」；账号 ADMIN 在企业版不多出权限，原来只看它，种子总管理是 SALES 就拦不住
  if (企业版()) {
    const org = await 读组织();
    return 能管设置of(org, targetId) && !有人能管设置(org, targetId);
  }
  const target = await prisma.user.findUnique({ where: { id: targetId }, select: { role: true, active: true } });
  if (!target || target.role !== "ADMIN" || !target.active) return false;
  const others = await prisma.user.count({
    where: { id: { not: targetId }, role: "ADMIN", active: true },
  });
  return others === 0;
}
