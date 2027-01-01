/** 渠道来访（T-1629 丁）：老客户再来时记下渠道和当时的渠道负责人。只记数据，不给人看 */
import type { Prisma } from "@/generated/prisma";
import { 分段写 } from "@/lib/sql-chunk";
import type { 当时状态 } from "./credit-core";

/** 同一录入人、同一客户、同一渠道在这段时间里再交一次算重复提交（同重复咨询的 10 分钟窗口） */
const 重复窗口毫秒 = 10 * 60_000;

export type 来访料 = {
  customerId: string;
  projectId?: string | null;
  followUpId?: string | null;
  /** 渠道名或 ID；没填、认不出的不记 */
  渠道?: string | null;
  at: Date;
  byUserId: string;
  entry: string;
  state: 当时状态;
  stuck?: boolean;
  releaseLogId?: string | null;
};

export async function 记来访(tx: Prisma.TransactionClient, 料: 来访料): Promise<void> {
  const { 渠道, ...行 } = 料;
  if (!渠道) return;
  const 认 = (await tx.channel.findUnique({ where: { name: 渠道 }, select: { id: true, channelOwnerId: true } })) ?? (await tx.channel.findUnique({ where: { id: 渠道 }, select: { id: true, channelOwnerId: true } }));
  if (!认) return;
  const 重 = await tx.entChannelVisit.findFirst({
    where: {
      customerId: 行.customerId,
      channelId: 认.id,
      OR: [...(行.followUpId ? [{ followUpId: 行.followUpId }] : []), { byUserId: 行.byUserId, at: { gte: new Date(行.at.getTime() - 重复窗口毫秒) } }],
    },
    select: { id: true },
  });
  if (重) return;
  await tx.entChannelVisit.create({ data: { ...行, channelId: 认.id, channelOwnerId: 认.channelOwnerId } });
}

/** 客户被彻底删掉时（撤销导入）一起删：来访表没有外键。超过一段的分段删 */
export function 删来访(tx: Prisma.TransactionClient, customerIds: string[]): Promise<{ count: number }> {
  return 分段写(customerIds, (段) => tx.entChannelVisit.deleteMany({ where: { customerId: { in: 段 } } }));
}
