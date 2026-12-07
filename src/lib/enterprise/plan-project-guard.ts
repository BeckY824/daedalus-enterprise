import { defaultClient } from "@/lib/prisma";
import { 企业版只用项目 } from "@/lib/enterprise/project-only";
import { 客户页可见项目ids } from "@/lib/enterprise/customer-follow-feed";

export const 同事项目计划话 = "这条计划挂在同事负责的项目上，你看不到这个项目，不能改、删、完成它";

/**
 * 服务端写计划的挡（P-看-12、P-界面-62）：客户页已把同事项目上的计划藏起来（滤同事项目计划），
 * 这里让改 / 删 / 完成同一条口径——计划挂在项目上、不是本人的、项目不在我看得到的那一份里 = 拒。
 * 没挂项目的（含 P-转-10 市场留下的）、本人的、可见项目上的照旧交给 客户事项挡。企业版只用项目之外不挡。
 * 用外面的 prisma，别在事务里调（库只开 1 个连接）
 */
export async function 同事项目计划挡(me: { id: string; role?: string }, 计划id: string): Promise<string | null> {
  if (!(await 企业版只用项目())) return null;
  const p = await defaultClient.followPlan.findUnique({ where: { id: 计划id }, select: { customerId: true, ownerId: true, projectId: true } });
  if (!p || p.projectId == null || p.ownerId === me.id) return null;
  return (await 客户页可见项目ids(me, p.customerId)).has(p.projectId) ? null : 同事项目计划话;
}
