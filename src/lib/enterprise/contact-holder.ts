/**
 * 联系人负责人（T-1359，Even E-1399 / E-1666）：「共享给谁，谁就是当前的负责人」。只显示，不改归属、不改谁能看。
 * 共享给 = 这位客户没结束项目上的项目负责人和已进组组员（客户负责人本人不算）；一位都没有就是客户负责人（停用了名字后写明）。
 * 现算不存快照。调用方要先确认当前人看得到这位客户：这里绕开限定层读。
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";

export const 公海无负责人话 = "暂无，客户在公海";

type 客户行 = { salesOwnerId: string | null; salesOwner: { name: string; active: boolean } | null; pool: object | null };

/** 已取 = 页面手里那一行（客户页每次打开都要算，不再查一遍客户） */
export async function 联系人负责人(customerId: string, 已取?: 客户行): Promise<string | null> {
  const 客 = 已取 ?? await 看全部(() => prisma.customer.findFirst({
    where: { id: customerId, deletedAt: null },
    select: { salesOwnerId: true, salesOwner: { select: { name: true, active: true } }, pool: { select: { customerId: true } } },
  }));
  if (!客) return null;
  if (客.pool) return 公海无负责人话;
  // 一句查完：没结束、不在公海的项目的负责人和已进组组员，只要在职的；先建的项目在前，负责人排在组员前
  const 人们 = await prisma.$queryRaw<{ id: string; name: string }[]>`
    SELECT u."id", u."name" FROM (
      SELECT p."ownerId" AS uid, p."createdAt" AS at, p."id" AS pid, '' AS mid FROM "Project" p
        WHERE p."customerId" = ${customerId} AND p."deletedAt" IS NULL AND p."pooledAt" IS NULL AND p."result" IS NULL
      UNION ALL
      SELECT m."userId", p."createdAt", p."id", m."id" FROM "Project" p JOIN "ProjectMember" m ON m."projectId" = p."id" AND m."inviteStatus" = 'JOINED'
        WHERE p."customerId" = ${customerId} AND p."deletedAt" IS NULL AND p."pooledAt" IS NULL AND p."result" IS NULL
    ) x JOIN "User" u ON u."id" = x.uid AND u."active" = 1
    ORDER BY x.at, x.pid, x.mid`;
  const 共享给 = [...new Map(人们.filter((u) => u.id !== 客.salesOwnerId).map((u) => [u.id, u.name])).values()];
  if (共享给.length) return 共享给.join("、");
  return 客.salesOwner ? `${客.salesOwner.name}${客.salesOwner.active ? "" : "（已停用）"}` : null;
}
