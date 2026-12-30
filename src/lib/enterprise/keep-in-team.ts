/**
 * 转让客户时「原负责人留在项目组」（T-1752，默认不留）：跟着客户一起换了负责人的项目，把原负责人加成项目组成员。
 * 当场转、接手人确认都在换负责人的同一笔事务里调 留在项目组；撤销转让在同一笔事务里调 撤留组。
 */
import type { Prisma } from "@/generated/prisma";
import { 分段查, 分片 } from "@/lib/sql-chunk";

/** 原负责人停用的不加；已经在组里的不动，邀请中、拒过的改成已进组。回新进组的项目（写操作日志用） */
export async function 留在项目组(tx: Prisma.TransactionClient, 项目ids: readonly string[], 原负责人: string, 发起人: string): Promise<string[]> {
  if (!项目ids.length || !(await tx.user.findFirst({ where: { id: 原负责人, active: true }, select: { id: true } }))) return [];
  const 有 = new Map((await 分段查([...new Set(项目ids)], (段) => tx.projectMember.findMany({ where: { userId: 原负责人, projectId: { in: 段 } }, select: { projectId: true, inviteStatus: true } }))).map((m) => [m.projectId, m.inviteStatus]));
  const 要 = [...new Set(项目ids)].filter((id) => 有.get(id) !== "JOINED");
  for (const 段 of 分片(要.filter((id) => 有.has(id)))) await tx.projectMember.updateMany({ where: { userId: 原负责人, projectId: { in: 段 } }, data: { inviteStatus: "JOINED" } });
  for (const 段 of 分片(要.filter((id) => !有.has(id)))) await tx.projectMember.createMany({ data: 段.map((projectId) => ({ projectId, userId: 原负责人, roleId: null, inviteStatus: "JOINED", invitedById: 发起人 })) });
  return 要;
}

/** 撤销转让：只去掉这次加进去的（同一位发起人加的、不早于这次转让）；本来就在组里的、后来别人请进来的不动 */
export async function 撤留组(tx: Prisma.TransactionClient, 项目ids: readonly string[], 原负责人: string, 发起人: string, 转让时刻: Date): Promise<void> {
  for (const 段 of 分片([...new Set(项目ids)])) await tx.projectMember.deleteMany({ where: { projectId: { in: 段 }, userId: 原负责人, invitedById: 发起人, createdAt: { gte: 转让时刻 } } });
}

/** 这几位客户的负责人名下有没有自己的项目（不在公海）：没有就不给勾「留在项目组」，单子上也不记。要在 看全部 里或本人看得到的范围里调 */
export async function 有自己的项目(db: Prisma.TransactionClient, 客户ids: readonly string[]): Promise<boolean> {
  const 主 = new Map((await 分段查([...new Set(客户ids)], (段) => db.customer.findMany({ where: { id: { in: 段 } }, select: { id: true, salesOwnerId: true } }))).map((c) => [c.id, c.salesOwnerId]));
  const 们 = await 分段查([...主.keys()], (段) => db.project.findMany({ where: { customerId: { in: 段 }, deletedAt: null }, select: { customerId: true, ownerId: true, pooledAt: true } }));
  return 们.some((p) => !p.pooledAt && p.ownerId === 主.get(p.customerId));
}

/** 带走之前查：各位原负责人在这批客户上自己负责的项目（同事的待分配、在推的不算）。换负责人之后认不出人，所以分两步 */
export async function 原归项目(tx: Prisma.TransactionClient, 换: readonly { customerId: string; 旧: string }[]): Promise<Map<string, string[]>> {
  const 旧of = new Map(换.map((c) => [c.customerId, c.旧]));
  const 出 = new Map<string, string[]>();
  for (const p of await 分段查([...旧of.keys()], (段) => tx.project.findMany({ where: { customerId: { in: 段 } }, select: { id: true, customerId: true, ownerId: true } }))) {
    const 旧 = 旧of.get(p.customerId);
    if (旧 && p.ownerId === 旧) 出.set(旧, [...(出.get(旧) ?? []), p.id]);
  }
  return 出;
}

/** 带走之后调：只给这次真转走了的（带走记下的项目）按原负责人各留一次组。回新进组的项目编号 */
export async function 按人留组(tx: Prisma.TransactionClient, 原归: ReadonlyMap<string, readonly string[]>, 转走了: readonly string[], 发起人: string): Promise<string[]> {
  const 走 = new Set(转走了);
  const 进组: string[] = [];
  for (const [旧, ids] of 原归) 进组.push(...(await 留在项目组(tx, ids.filter((id) => 走.has(id)), 旧, 发起人)));
  return 进组;
}

/** 撤销改负责人、项目还回去之后调：时刻取这组客户里最早的一次转让（没有记录就不动），只看这次还回去的项目 */
export async function 撤回时撤留组(tx: Prisma.TransactionClient, 带走项目: readonly string[], 客户ids: readonly string[], 原负责人: string, 发起人: string, 转让时刻: ReadonlyMap<string, Date>): Promise<void> {
  const 时刻 = 客户ids.map((id) => 转让时刻.get(id)).filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime())[0];
  if (!时刻) return;
  const 客 = new Set(客户ids);
  const 还了 = (await 分段查(带走项目, (段) => tx.project.findMany({ where: { id: { in: 段 }, ownerId: 原负责人 }, select: { id: true, customerId: true } }))).filter((p) => 客.has(p.customerId));
  await 撤留组(tx, 还了.map((p) => p.id), 原负责人, 发起人, 时刻);
}
