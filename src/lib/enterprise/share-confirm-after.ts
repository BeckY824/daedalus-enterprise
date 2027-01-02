import type { SessionUser } from "@/lib/auth";
import { 客户页项目地址 } from "@/lib/biz-core/customer-detail-link";
import { 成立后的客户 } from "@/lib/enterprise/share-confirm";
import { 项目页去向 } from "@/lib/biz-core/project-page-where";

/**
 * 同意后下一步去哪（共享确认条在项目页上点完用）：
 *  - 处理人还看得到项目页 = null（原地刷新）
 *  - 项目页会把他转走（客户页 / 市场列表）= 转去那里
 *  - 看不到项目页（客户负责人本来就不是项目负责人，权限不放宽）= 客户详情的项目区
 * 拒绝后项目留在软删态，页面本来就给「已拒绝」精简条，不走这里
 */
export async function 同意后去处(me: SessionUser, projectId: string): Promise<string | null> {
  const 去 = await 项目页去向(me, projectId);
  if (去.种 === "转向" || 去.种 === "客户页") return 去.到;
  if (去.种 === "留") return null;
  const 客户 = await 成立后的客户({ id: me.id, name: me.name }, projectId);
  return 客户 ? 客户页项目地址(客户, projectId) : null;
}
