/** 装配层：渠道来访（T-1629）的记和删。没装渠道包：什么都不做 */
import type { Prisma } from "@/generated/prisma";
import { 装着 } from "./installed";
import { 记来访, 删来访, type 来访料 } from "@/packs/channels/lib/visit-db";
import type { 包名 } from "@/lib/pack-slots";

export function 来访口of(装: (包: 包名) => boolean = 装着) {
  return {
    记来访: async (tx: Prisma.TransactionClient, 料: 来访料): Promise<void> => {
      if (装("渠道")) await 记来访(tx, 料);
    },
    删来访: async (tx: Prisma.TransactionClient, customerIds: string[]): Promise<{ count: number }> => (装("渠道") ? 删来访(tx, customerIds) : { count: 0 }),
  };
}
export const 来访口 = 来访口of();
