import { 仅项目客户们 } from "@/lib/biz-core/project-only-customers";
import { prisma } from "@/lib/prisma";
import { 有, 有管理范围, 是管理层, 能看全部, 只读角色, 是兼管理员, 教练看全部, 只看的人, type 谁 } from "@/lib/biz-core/permissions";
import { 按线范围of } from "@/lib/biz-core/line-viewer";
import type { 组织 } from "@/lib/project-core/org-core";

/**
 * 客户页「范围」这一格有没有「我可见的」（Even E-1618：「非管理（无下属的用户）就不用显示」）：在 有管理范围 里去掉只靠渠道运营角色进来的、又没有下属的。
 * 停用前直属上级是他的人还在他可见范围里（visibility.ts 离职上级），有这种人的保留，不然那些客户他就找不到了。只管这一格，别的地方照旧认 有管理范围
 */
export function 有可见范围项(me: 谁, org: 组织 | null): boolean {
  if (!org || !有管理范围(me, org)) return false;
  if (!有(org, me.id, ["channel_ops"])) return true;
  return 是管理层(me, org) || 能看全部(me, org) || 只读角色(me, org) || 是兼管理员(me, org) || 教练看全部(me, org) || 有(org, me.id, ["marketing_mgr"]) || !!只看的人(org, me.id) || !!按线范围of(org, me.id) || [...(org.离职上级?.values() ?? [])].includes(me.id);
}

/** 「范围」这一格按人定的两件事：有没有「我可见的」；没有的再看名下是不是一位客户也没有（默认落「我参与的」） */
export async function 范围身份(me: 谁, org: 组织 | null): Promise<{ 有可见项: boolean; 名下空: boolean }> {
  const 有可见项 = 有可见范围项(me, org);
  // 名下没客户、但在别人客户下负责项目的不算空：那些项目摆在「我负责的」（仅项目安全条件），落到「我参与的」就看不见了
  const 名下空 = !有可见项 && !!org
    && !(await prisma.customer.findFirst({ where: { salesOwnerId: me.id, pool: { is: null } }, select: { id: true } }))
    && !(await 仅项目客户们(me)).size;
  return { 有可见项, 名下空 };
}
