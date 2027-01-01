import { prisma } from "../prisma";
import { 一批id数 } from "@/lib/project-core/pool-owner";
import { 分片 } from "../sql-chunk";
import { 看全部 } from "../team-scope";

/**
 * 这个人有没有「沾到」公海客户：自己负责的公海客户，或自己是已加入组员（JOINED）、没删的项目所在的客户在公海里（公海按业务线，1212A-64b 缓存键用）。
 * 1214A-poolid：原来是一句 OR（自己负责 OR 项目组员），SQLite 顺公海客户逐位扫，开着「公海按业务线」时占首屏约 280 ms；
 * 拆成两路各走各的索引（Customer_salesOwnerId_idx、ProjectMember_userId_idx），结果与那句 OR 一致。
 */
export async function 沾到公海客户(userId: string): Promise<boolean> {
  return 看全部(async () => {
    if (await prisma.customer.findFirst({ where: { pool: { isNot: null }, salesOwnerId: userId }, select: { id: true } })) return true;
    const 组员项目 = await prisma.projectMember.findMany({ where: { userId, inviteStatus: "JOINED", project: { deletedAt: null } }, select: { project: { select: { customerId: true } } } });
    for (const 段 of 分片([...new Set(组员项目.map((m) => m.project.customerId))], 一批id数)) {
      if (await prisma.customer.findFirst({ where: { id: { in: 段 }, pool: { isNot: null } }, select: { id: true } })) return true;
    }
    return false;
  });
}
