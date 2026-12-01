/**
 * 无效原因「销售自述客户终止、无沟通佐证」的附件门槛（E-612 / E-637）：
 * 选了这个原因标无效，系统看这位客户最近一条沟通（不算任务、提醒）有没有附件，没有就不让提交。
 * 公海标无效、改项目节点判无效、终止进程、线索初判四个服务端入口共用这一处；不给任何角色放行；别的无效原因不受影响。
 * 原因值是字典里的一项（客户服务器上写入的数据，不在默认项里），所以按值认，文案只写在这里一处。
 */
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { 不算沟通的类型 } from "@/lib/enterprise/tri-state-quota";
import { 不是同号留痕 } from "@/lib/enterprise/same-number-mark";

export const 需附件的无效原因 = "销售自述客户终止、无沟通佐证";
export const 无效要附件话 = "请先补一条带附件的沟通";

/** 这位客户最近一条沟通（没删、不算任务提醒和系统同号留痕、不算未来时间，按发生时间倒序第一条）有没有附件 */
export async function 最近沟通有附件(customerId: string, 库: Prisma.TransactionClient = prisma): Promise<boolean> {
  const 最近 = await 库.followUp.findFirst({
    where: { customerId, deletedAt: null, type: { notIn: [...不算沟通的类型] }, occurredAt: { lte: new Date() }, ...不是同号留痕 },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    select: { id: true },
  });
  if (!最近) return false;
  return (await 库.attachment.count({ where: { followUpId: 最近.id } })) > 0;
}

/** 选的原因是这一项时，逐个客户核；有一个不过就回那句提示，都过或原因不是这一项回 null */
export async function 核无效原因附件(原因值: string | null | undefined, customerIds: readonly string[], 库: Prisma.TransactionClient = prisma): Promise<string | null> {
  if (原因值 !== 需附件的无效原因) return null;
  for (const id of new Set(customerIds)) {
    if (!(await 最近沟通有附件(id, 库))) return 无效要附件话;
  }
  return null;
}
