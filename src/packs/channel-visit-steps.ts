/** 装配层：重复咨询要记的渠道来访（T-1629）。没装渠道包：什么都不记 */
import type { Prisma } from "@/generated/prisma";
import { 装着 } from "./installed";
import { 记来访, type 来访料 } from "@/packs/channels/lib/visit-db";
import type { 包名 } from "@/lib/pack-slots";

export function 来访口of(装: (包: 包名) => boolean = 装着) {
  return {
    记来访: async (tx: Prisma.TransactionClient, 料: 来访料): Promise<void> => {
      if (装("渠道")) await 记来访(tx, 料);
    },
  };
}
export const 来访口 = 来访口of();
