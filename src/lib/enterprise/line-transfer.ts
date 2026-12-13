/**
 * 条线总管理转「本线、但不是自己下属」的客户（口径 P-转-01 ③）的共用判定：
 * 服务端转让（customers/actions.ts assignSalesOwner、patchCustomer）和页面入口（客户列表勾选框 / 操作列 / 详情「客户转让」）认同一份，不写两套。
 * 这些客户读范围放开（本线成员）、写范围只有自己和实线下属，所以落在「只读」名单里：不放这一份，页面就灰、服务端也先被 虚线只读挡 拦。
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 权限组织 } from "@/lib/enterprise/org";
import { 条线范围of } from "@/lib/enterprise/line-viewer";
import { 能转让客户, type 谁 } from "@/lib/enterprise/permissions";

/**
 * 只认「条线总管理 + 负责人在他的转让名单里（条线范围of 转让人们：本人、实线下属、本线成员；别线虚线下属不在）+ 能转让客户 过」的那几位，
 * 回 编号 → 判权限时的负责人（写库的事务里按它再核一次没被别人转走）。公海里的、没负责人的不放；不是企业版 / 不是条线总管理一律空（不查库）
 */
export async function 本线能转的(me: 谁, ids: string[]): Promise<Map<string, string>> {
  const org = await 权限组织(); // 不是企业版回 null
  const 线 = org ? 条线范围of(org, me.id) : null;
  if (!org || !线 || !ids.length) return new Map();
  const 们 = await 看全部(() => 分段查(ids, (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { id: true, salesOwnerId: true, pool: { select: { customerId: true } } } })));
  return new Map(们.filter((c) => !c.pool && !!c.salesOwnerId && 线.转让人们.includes(c.salesOwnerId) && 能转让客户(me, { salesOwnerId: c.salesOwnerId, 在公海: false }, org)).map((c) => [c.id, c.salesOwnerId as string]));
}
