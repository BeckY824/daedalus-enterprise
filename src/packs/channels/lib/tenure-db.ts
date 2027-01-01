/** 渠道历任（T-1629 戊）：记下每一任渠道负责人从哪天到哪天。凡是写 Channel.channelOwnerId 的地方，同一个事务里调 换人 */
import type { Prisma } from "@/generated/prisma";
import { 事务里读 } from "@/lib/pack-read";
import type { 只读库 } from "@/lib/pack-db";
import { 分段查 } from "@/lib/sql-chunk";
import type { 任期 } from "./credit-tenure";

/** 关旧段、开新段；还是同一个人不动。新负责人传 null = 只关不开 */
export async function 换人(tx: Prisma.TransactionClient, channelId: string, 新负责人: string | null, byUserId: string, 现在: Date): Promise<void> {
  const 开着 = await tx.entChannelTenure.findMany({ where: { channelId, endAt: null }, select: { userId: true } });
  if (开着.length === 1 && 开着[0].userId === 新负责人) return;
  if (开着.length) await tx.entChannelTenure.updateMany({ where: { channelId, endAt: null }, data: { endAt: 现在 } });
  if (新负责人) await tx.entChannelTenure.create({ data: { channelId, userId: 新负责人, startAt: 现在, byUserId } });
}

/**
 * 一批渠道的历任，按接手先后；没有记录的渠道不在表里。
 * 接手之后离过职的一律读成离职（含先换渠道、后来才离职的），时刻取接手后的第一次离职。
 */
export async function 读历任(channelIds: string[], db: Pick<Prisma.TransactionClient, "entChannelTenure"> & 只读库<"entTenure">): Promise<Map<string, 任期[]>> {
  const 段们 = await 分段查(channelIds, (段) => db.entChannelTenure.findMany({ where: { channelId: { in: 段 } }, orderBy: [{ startAt: "asc" }, { createdAt: "asc" }] }));
  const 人们 = [...new Set(段们.map((r) => r.userId))];
  const 离职们 = await 分段查(人们, (段) => 事务里读("渠道", "人员", db).entTenure.findMany({ where: { userId: { in: 段 }, endAt: { not: null } }, select: { userId: true, endAt: true } }));
  const 出 = new Map<string, 任期[]>();
  for (const r of 段们) {
    const 接手时刻 = r.startAt.getTime();
    const 之后离职 = 离职们.filter((d) => d.userId === r.userId && d.endAt!.getTime() >= 接手时刻).map((d) => d.endAt!.getTime());
    const 离开: 任期["离开"] = 之后离职.length
      ? { 原因: "离职", 时刻: Math.min(...之后离职) }
      : r.endAt ? { 原因: "换渠道", 时刻: r.endAt.getTime() } : null;
    if (!出.has(r.channelId)) 出.set(r.channelId, []);
    出.get(r.channelId)!.push({ 人: r.userId, 接手时刻, 转正时刻: r.regularAt?.getTime() ?? null, 离开 });
  }
  return 出;
}
