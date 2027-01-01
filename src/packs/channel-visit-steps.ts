/** 装配层：渠道来访（T-1629）的记和删。没装渠道包：什么都不做；停付费：不记新的，撤销导入照删 */
import type { Prisma } from "@/generated/prisma";
import { 在用, 装着 } from "./installed";
import { 记来访, 删来访, type 来访料 } from "@/packs/channels/lib/visit-db";
import { 删来访放行 } from "@/lib/packs-paused";
import type { 包名 } from "@/lib/pack-slots";

type 判 = (包: 包名) => boolean;
export function 来访口of(装: 判 = 装着, 用: 判 = 在用) {
  return {
    记来访: async (tx: Prisma.TransactionClient, 料: 来访料): Promise<void> => {
      if (装("渠道") && 用("渠道")) await 记来访(tx, 料);
    },
    删来访: async (tx: Prisma.TransactionClient, customerIds: string[]): Promise<{ count: number }> =>
      装("渠道") ? 删来访放行(() => 删来访(tx, customerIds)) : { count: 0 },
  };
}
export const 来访口 = 来访口of();
