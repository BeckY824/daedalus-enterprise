/**
 * 汇率缓存接口。过去日子的汇率不会变，可以长期存。
 * 本单只给内存实现；要落库「待 A 单迁移时加」一张只增不改的表（币种、请求日、取到日、汇率、来源），
 * 用同样的 FxCache 接口接上即可，调用方不用改。
 */
export type FxCacheEntry = { rate: number; rateDate: string; source: string };

export interface FxCache {
  get(key: string): Promise<FxCacheEntry | undefined>;
  set(key: string, entry: FxCacheEntry): Promise<void>;
}

export function memoryFxCache(): FxCache {
  const m = new Map<string, FxCacheEntry>();
  return {
    get: async (k) => m.get(k),
    set: async (k, e) => {
      m.set(k, e);
    },
  };
}

export const fxCacheKey = (currency: string, day: string): string => `${currency}|${day}`;
