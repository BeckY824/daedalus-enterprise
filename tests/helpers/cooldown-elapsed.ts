import type { PrismaClient } from "@/generated/prisma";

/**
 * 公海转回冷却（E-926 二）：把库里已有的「放进公海 / 被收回」留痕整体往前挪 100 天（先后顺序不变），等于冷却期早就过了。
 * 老用例测的是「原负责人回避只认最近一次放进公海的人」，不是冷却，用它把冷却摘出去；冷却自己的用例在 ent-return-cooldown*.test.ts。时钟不写死日期，按当前时刻偏移
 */
export async function 冷却过完(db: PrismaClient, 天数 = 100): Promise<void> {
  const 挪 = (d: Date) => new Date(d.getTime() - 天数 * 86400_000);
  for (const r of await db.customerOwnerLog.findMany({ where: { kind: { in: ["pool-release", "overdue-assign"] } }, select: { id: true, at: true } })) {
    await db.customerOwnerLog.update({ where: { id: r.id }, data: { at: 挪(r.at) } });
  }
  for (const r of await db.projectNodeLog.findMany({ where: { OR: [{ kind: "pool-release" }, { kind: "transfer", userId: "system" }] }, select: { id: true, at: true } })) {
    await db.projectNodeLog.update({ where: { id: r.id }, data: { at: 挪(r.at) } });
  }
}
