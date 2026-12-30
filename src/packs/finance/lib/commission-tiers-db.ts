/**
 * 溢价分档（T-0698）读写库的几小段：比档用的汇率、已固定那一行怎么重算、设置里按人那一格怎么原样保留。只在服务端用；算法在 commission.ts
 */
import type { Prisma } from "@/generated/prisma";
import { 默认币种 } from "@/lib/currency";
import { 包库 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 回款汇率开着 } from "@/lib/project/payment-fx-switch";
import { 提成负责人, 溢价分档问题, 算提成, 算溢价, 算结算金额提成, type 有效比例, type 提成算式, type 单设比例, type 溢价档 } from "@/packs/finance/lib/commission";
import { 读公式快照 } from "@/packs/finance/lib/commission-formula";

const prisma = 包库("财务");

/** 要不要拿汇率比档：分了档、外币、溢价大于 0 才要；别的（单一比例、人民币、没溢价）缺汇率也照旧出数、照旧固定 */
export const 要档汇率 = (比例: 有效比例, 币种: string, 成交: number, 底价: number): boolean => !!比例.溢价分档 && 币种 !== 默认币种 && 算溢价(成交, 底价) > 0;

/**
 * 比档用的赢单日汇率（E-1540 第 6 题 A）= EntProjectFx 里成交币种那一行，不是回款汇率、也不是合同币种那行。
 * 人民币 / 用不到 = 1；回款汇率没开（表里有旧率也不读）、还没进订单（没有赢单日，退回来的旧率不算）、没取到 = null
 */
export async function 取档汇率(db: Pick<Prisma.TransactionClient, "entProjectFx">, p: { id: string; phase: string }, 比例: 有效比例, 币种: string, 成交: number, 底价: number | null): Promise<number | null> {
  if (底价 == null || !要档汇率(比例, 币种, 成交, 底价)) return 1;
  if (!回款汇率开着() || p.phase !== "订单") return null;
  return (await db.entProjectFx.findUnique({ where: { projectId_currency: { projectId: p.id, currency: 币种 } }, select: { rate: true } }))?.rate ?? null;
}

export type 固定列 = {
  fixedDeal: number | null; fixedBase: number | null; fixedRateBase: number | null; fixedRatePremium: number | null;
  fixedMode?: string | null; fixedRateAmount?: number | null; fixedPremiumTiers?: string | null; fixedTierFxRate?: number | null; fixedFormula?: string | null;
};

/** 固定那一刻的比例：有档位表用它，否则单一比例；都没有 / 档位表认不出 = null */
export function 固定行比例(c: 固定列): 有效比例 | null {
  if (c.fixedRateBase == null) return null;
  if (c.fixedPremiumTiers == null) return c.fixedRatePremium == null ? null : { 底价比例: c.fixedRateBase, 溢价比例: c.fixedRatePremium };
  try {
    const 档 = JSON.parse(c.fixedPremiumTiers) as 溢价档[];
    return 溢价分档问题(档) ? null : { 底价比例: c.fixedRateBase, 溢价比例: null, 溢价分档: 档 };
  } catch { return null; }
}

/** 底价口径已固定的行按当时自己存的成交、底价、比例（或档位和汇率）重算；不读现在的设置和汇率表 */
export function 固定行算式(c: 固定列): (提成算式 & { 比例: 有效比例 }) | null {
  const 比例 = 固定行比例(c);
  const 算 = 比例 && c.fixedBase != null ? 算提成(c.fixedDeal, c.fixedBase, 比例, c.fixedTierFxRate ?? 1) : null;
  return 比例 && 算 ? { ...算, 比例 } : null;
}

/** 已固定的这一行按当时的口径重算的合计；和 fixedTotal 不一样 = 被「更正实际提成」改过（撤销结算确认退回提成时留记录用） */
export function 固定行算式合计(c: 固定列): number | null {
  if (c.fixedMode === "结算金额") return 算结算金额提成(c.fixedDeal, c.fixedRateAmount)?.合计 ?? null;
  if (c.fixedMode === "公式") return 读公式快照(c.fixedFormula)?.合计 ?? null; // 只按快照重算，不读现在的公式
  return c.fixedMode == null ? 固定行算式(c)?.合计 ?? null : null;
}

/** 撤销确认、退出订单时清掉固定值：两处共用，加列只改这里 */
export const 清固定列 = {
  fixedAt: null, fixedOwnerId: null, fixedShares: null, fixedDeal: null, fixedBase: null, fixedRateBase: null, fixedRatePremium: null, fixedTotal: null,
  fixedMode: null, fixedRateAmount: null, fixedCurrency: null, fixedPremiumTiers: null, fixedTierFxRate: null, fixedFormula: null,
} as const;

const 是对象 = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const 认识的 = new Set(["底价比例", "溢价比例", "口径", "结算金额比例", "溢价分档"]);

/**
 * 把改了的人写回按人设置那一格：没改的人原样留着；改了的人不认识的字段也留着（以后加了字段，旧代码存一次不会抹掉）。
 * 溢价没动、库里的档位表是坏的：坏的原文留着，不当成「没分档」
 */
export function 写回按人设置(库里: unknown, 改了: readonly { userId: string; 后: 单设比例 | null }[]): Record<string, unknown> {
  const 出: Record<string, unknown> = 是对象(库里) ? { ...库里 } : {};
  for (const { userId, 后 } of 改了) {
    const 旧 = 是对象(出[userId]) ? (出[userId] as Record<string, unknown>) : {};
    const { 溢价分档坏, ...好 } = 后 ?? {};
    const 新 = { ...Object.fromEntries(Object.entries(旧).filter(([k]) => !认识的.has(k))), ...好, ...(溢价分档坏 ? { 溢价分档: 旧.溢价分档 } : {}) };
    if (Object.keys(新).length) 出[userId] = 新;
    else delete 出[userId];
  }
  return 出;
}

export type 提成项目数 = Record<string, { 没固定: number; 已固定: number }>;
/** 每个负责人名下填了底价的项目：没固定的（预估会跟着新比例变；异常状态不计提成，不算）、已固定的（不变）各几个。设置页改分档、保存前给人看一眼影响用；只有个数 */
export async function 提成项目数(): Promise<提成项目数> {
  const 们 = await 看全部(() => prisma.project.findMany({
    where: { deletedAt: null, commissionOfflineSettledAt: null, commissionOfflinePendingAt: null, entCommission: { is: { OR: [{ fixedAt: { not: null } }, { basePrice: { gt: 0 } }] } } },
    select: { ownerId: true, result: true, entCommission: { select: { fixedAt: true, fixedOwnerId: true } } },
  }));
  const 出: 提成项目数 = {};
  for (const p of 们) if (p.entCommission?.fixedAt || p.result !== "异常状态") (出[提成负责人(p.ownerId, p.entCommission)] ??= { 没固定: 0, 已固定: 0 })[p.entCommission?.fixedAt ? "已固定" : "没固定"]++;
  return 出;
}
