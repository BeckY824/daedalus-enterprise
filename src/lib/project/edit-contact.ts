import { prisma } from "@/lib/prisma";
import { 能力, 能力表 } from "@/lib/capability";
import { 公海按线开着 } from "@/lib/enterprise/pool-by-line-switch";
import { 别线公海只读 } from "@/lib/enterprise/pool-line-view";
import type { 谁 } from "@/lib/enterprise/permissions";

/**
 * 改项目前收掉「不是他清的」空联系人。
 * 客户在别线公海（T-0759）：项目页不下发联系人，编辑框 / 转让整份交回来的 contactId 是空的，照收就把原来挂的联系人清掉了——这一格当没传
 * 只负责项目、看不到客户的人同理（T-0727）：交回来的空不是他清的
 */
export async function 收掉没清的联系人<T extends { contactId?: string | null }>(me: 谁, projectId: string, patch: T): Promise<T> {
  if (patch.contactId !== undefined && 能力(能力表.项目)) {
    const 现 = await prisma.project.findUnique({ where: { id: String(projectId ?? "") }, select: { customerId: true } });
    if (现 && (((await 公海按线开着()) && (await 别线公海只读(me, 现.customerId))) || (!patch.contactId && !(await prisma.customer.findUnique({ where: { id: 现.customerId }, select: { id: true } }))))) return { ...patch, contactId: undefined };
  }
  return patch;
}
