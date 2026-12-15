/**
 * 汇率缓存落库（金额第二刀 A 单，表 EntFxRate）：和 lib/fx 的 FxCache 接口同形（get / set，键 = `币种|请求日`），
 * 汇率模块（1214a-fx 分支）合进来以后，C 单把 dbFxCache() 传给 getFxRate 的 cache 即可，调用方不用改。
 * 只增不改：同一个 币种 + 请求日 已经有了就不再写（过去日子的汇率不会变）；这里不判「过去 / 将来」，那是 getFxRate 的事（它只把过去日子的成功取数交给 set）。
 */
import { prisma } from "@/lib/prisma";

export type 汇率缓存项 = { rate: number; rateDate: string; source: string };

export function 汇率缓存键(currency: string, day: string): string {
  return `${currency}|${day}`;
}

function 拆(key: string): { currency: string; day: string } | null {
  const i = key.indexOf("|");
  return i > 0 && i < key.length - 1 ? { currency: key.slice(0, i), day: key.slice(i + 1) } : null;
}

export function dbFxCache(): { get(key: string): Promise<汇率缓存项 | undefined>; set(key: string, entry: 汇率缓存项): Promise<void> } {
  return {
    async get(key) {
      const k = 拆(key);
      if (!k) return undefined;
      const r = await prisma.entFxRate.findUnique({ where: { currency_day: k } });
      return r ? { rate: r.rate, rateDate: r.rateDay, source: r.source } : undefined;
    },
    async set(key, entry) {
      const k = 拆(key);
      if (!k || !Number.isFinite(entry.rate) || entry.rate <= 0) return;
      await prisma.entFxRate.upsert({ where: { currency_day: k }, update: {}, create: { ...k, rate: entry.rate, rateDay: entry.rateDate, source: entry.source } });
    },
  };
}
