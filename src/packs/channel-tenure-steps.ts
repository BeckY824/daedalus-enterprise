/** 装配层：底座改渠道负责人时记历任（T-1629）。没装渠道包：什么都不记 */
import type { Prisma } from "@/generated/prisma";
import { 装着 } from "./installed";
import { 换人 } from "@/packs/channels/lib/tenure-db";
import type { 包名 } from "@/lib/pack-slots";
import { 记历任段 } from "@/lib/packs-paused";

export function 历任口of(装: (包: 包名) => boolean = 装着) {
  return {
    换人: async (tx: Prisma.TransactionClient, channelId: string, 新负责人: string | null, byUserId: string, 现在: Date): Promise<void> => {
      if (装("渠道")) await 记历任段(() => 换人(tx, channelId, 新负责人, byUserId, 现在));
    },
  };
}
export const 历任口 = 历任口of();
