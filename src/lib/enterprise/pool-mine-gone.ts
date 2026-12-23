import { prisma, defaultClient } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";

/**
 * 选的客户里自己已经看不到的，有几位是从自己手里进的公海（原负责人放进去后就看不到了）：这几位说「已经在公海里了」，
 * 别的看不到的（转给同事了）不算，界面说「已经不在你名下」（T-0942）。只认自己放的 / 从自己名下进去的，不替别的客户报状态。
 * 只有企业版会看不到，调用方先判版本。
 */
export async function 看不到但在公海(我: string, ids: readonly string[], 看得到: readonly { id: string }[]): Promise<number> {
  const 见 = new Set(看得到.map((c) => c.id));
  const 没见 = [...new Set(ids)].filter((id) => !见.has(id));
  if (!没见.length) return 0;
  return 看全部(async () => {
    const 池 = await 分段查(没见, (段) => prisma.customerPool.findMany({ where: { customerId: { in: 段 } }, select: { customerId: true, userId: true } }));
    const 从我手里 = new Set((await 分段查(池.map((x) => x.customerId), (段) => prisma.customerOwnerLog.findMany({ where: { customerId: { in: 段 }, fromOwnerId: 我, kind: "pool-release" }, select: { customerId: true } }))).map((x) => x.customerId));
    return 池.filter((x) => x.userId === 我 || 从我手里.has(x.customerId)).length;
  });
}
