import { defaultClient } from "@/lib/prisma";
import { 企业版只用项目 } from "@/lib/enterprise/project-only";
import { 客户页可见项目ids } from "@/lib/enterprise/customer-follow-feed";
import { 权限组织 } from "@/lib/enterprise/org";
import { 是系统管理员 } from "@/lib/enterprise/permissions";
import { 滤同事项目计划, 藏无项目of } from "@/lib/enterprise/plan-owner-view";

export const 同事计划话 = "这条计划是同事的，你看不到它，不能改、删、完成它";
export const 同事项目计划话 = "这条计划挂在同事负责的项目上，你看不到这个项目，不能改、删、完成它";

/**
 * 服务端写计划的挡（P-看-12、P-界面-62）：客户页已把同事项目上的计划藏起来（滤同事项目计划），
 * 这里让改 / 删 / 完成同一条口径——计划挂在项目上、不是本人的、项目不在我看得到的那一份里 = 拒。
 * 没挂项目的：本人的照旧交给 客户事项挡；客户负责人对别人名下不挂项目的计划同样拒，含市场 / 渠运留下的也藏（E-927、E-925）。可见项目上的照旧交给 客户事项挡。企业版只用项目之外不挡。
 * 用外面的 prisma，别在事务里调（库只开 1 个连接）
 */
export async function 同事项目计划挡(me: { id: string; role?: string }, 计划id: string): Promise<string | null> {
  if (!(await 企业版只用项目())) return null;
  const p = await defaultClient.followPlan.findUnique({ where: { id: 计划id }, select: { customerId: true, ownerId: true, projectId: true } });
  if (!p || p.ownerId === me.id) return null;
  if (p.projectId == null) {
    // E-925：我是客户负责人（不是系统管理员）时，别人名下不挂项目的计划页面也藏了（滤同事项目计划 藏无项目），这里同口径拦，含市场 / 渠运留下的也藏（E-927）
    const [客户, org] = await Promise.all([defaultClient.customer.findUnique({ where: { id: p.customerId }, select: { salesOwnerId: true } }), 权限组织()]);
    const 藏 = 藏无项目of(org, me, 客户?.salesOwnerId, [p.ownerId]);
    return 藏 && 滤同事项目计划([p], new Set<string>(), me.id, 藏).隐藏数 ? 同事计划话 : null;
  }
  return (await 客户页可见项目ids(me, p.customerId)).has(p.projectId) ? null : 同事项目计划话;
}

export const 同事待办话 = "这条待办是同事的，你看不到它，不能改、删、完成它";
export const 别人待办话 = "这条待办是同事的，只有本人（或系统管理员）能改、删、完成它";

/**
 * 服务端写待办（Task）的挡（E-925 / E-927；12-07 收紧）：待办只有本人（ownerId）能改、删、完成，系统管理员照旧放行。
 * 项目负责人与客户负责人互相不能动对方的待办；客户负责人对要藏的（含市场 / 渠运留下的）仍说「看不到」那句。
 * 企业版只用项目之外不挡。用外面的 prisma，别在事务里调
 */
export async function 同事待办挡(me: { id: string; role?: string }, 待办id: string): Promise<string | null> {
  if (!(await 企业版只用项目())) return null;
  const t = await defaultClient.task.findUnique({ where: { id: 待办id }, select: { customerId: true, ownerId: true } });
  if (!t || t.ownerId === me.id) return null;
  const [客户, org] = await Promise.all([defaultClient.customer.findUnique({ where: { id: t.customerId }, select: { salesOwnerId: true } }), 权限组织()]);
  if (org && 是系统管理员(me, org)) return null;
  return 藏无项目of(org, me, 客户?.salesOwnerId, [t.ownerId]) ? 同事待办话 : 别人待办话;
}
