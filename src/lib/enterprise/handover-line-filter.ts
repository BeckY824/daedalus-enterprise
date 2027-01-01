/**
 * 1212A-70f：离职交接筛选里的「业务线」一项（接口约定见 ~/CRM/wt/70-接口.md）。
 * 业务线要看客户自己的线（标签，标签空按负责人取法），得带组织才判得出，所以不进纯函数 筛中()：服务端在筛中之后再按线筛一遍。
 * 取值：内贸 / 外贸 = 客户的线是这条；未标 = 判不出线（标签空且说不清，或「暂不分配」）。单值。
 * 不依赖 handover-filter.ts 的 整理筛选 是否保留这一项：这里自己从传入的原始对象里取。
 */
import type { 组织 } from "@/lib/project-core/org-core";
import { 对象的线, 批分两次交话, type 线行, type 线名 } from "@/lib/biz-core/owner-same-line-core";
import { 区域线of } from "@/lib/biz-core/customer-region";
import type { 客户地址 } from "@/lib/biz-core/customer-v2";
import { 整理筛选, 筛选了, type 交接筛选 } from "./handover-filter";

export type 业务线筛 = "内贸" | "外贸" | "未标";
export type 线筛选 = 交接筛选 & { 业务线?: 业务线筛 };

export const 取业务线筛 = (x: unknown): 业务线筛 | null => {
  const v = x && typeof x === "object" ? (x as Record<string, unknown>).业务线 : null;
  return v === "内贸" || v === "外贸" || v === "未标" ? v : null;
};

/** 服务端收前端传来的条件：五项走 整理筛选，再加业务线（只认三个值）。全空 = null */
export function 整理线筛选(x: unknown): 线筛选 | null {
  const 基 = 整理筛选(x);
  const 线 = 取业务线筛(x);
  if (!线) return 基;
  return { ...(基 ?? {}), 业务线: 线 };
}

export const 筛了 = (f: 线筛选 | null | undefined): boolean => 筛选了(f) || !!取业务线筛(f);

/** 交接判线用的一行：线行 + 客户地址（客户四格全空才看项目地址） */
export type 交接线行 = 线行 & Partial<客户地址> & { 项目地址?: Partial<客户地址> | null };

/**
 * T-1733 离职交接判线：对象的线 → 判不出（含「暂不分配」）按客户地址（空了看项目地址）→ 还没有按离职的人自己的线 → 都没有 = null（谁都能接）。
 * 只用在离职交接（筛选、页面行线、平均交给的两线判定）；不写库，不改标签。
 */
export function 交接的线(行: 交接线行, 离职人线: string | null | undefined, org: 组织): 线名 | null {
  return 对象的线(行, org) ?? 区域线of(行, 行.项目地址) ?? (离职人线 === "内贸" || 离职人线 === "外贸" ? 离职人线 : null);
}

/** 名下客户库里的行 → 交接线行（带公海历史，取法和 批客户线数 一致） */
export const 客户交接行 = (c: Partial<客户地址> & { bizLine: string | null; salesOwnerId: string | null; ownerLogs?: readonly { fromOwnerId: string | null }[] }): 交接线行 => ({
  bizLine: c.bizLine, ownerId: c.salesOwnerId, 公海前负责人们: c.ownerLogs?.map((x) => x.fromOwnerId),
  addrCountry: c.addrCountry, addrProvince: c.addrProvince, addrCity: c.addrCity, addrDistrict: c.addrDistrict,
});

/** 这位客户的线合不合筛选里的业务线；没筛业务线 = 合。客户行取自库（不在公海的） */
export function 线合(行: 交接线行, f: 线筛选 | null | undefined, org: 组织 | null, 离职人线?: string | null): boolean {
  const 要 = 取业务线筛(f);
  if (!要 || !org) return true;
  const 线 = 交接的线(行, 离职人线, org);
  return 要 === "未标" ? 线 === null : 线 === 要;
}

/** 这批要交的客户按 交接的线 两条线都有 =「请按业务线分两次交」；否则 null */
export function 交接两线问题(行们: readonly 交接线行[], 离职人线: string | null | undefined, org: 组织 | null, 接手人?: string): string | null {
  if (!org || (接手人 && org.成员.get(接手人)?.两边)) return null;
  const 数 = { 内贸: 0, 外贸: 0 };
  for (const 行 of 行们) {
    const 线 = 交接的线(行, 离职人线, org);
    if (线) 数[线]++;
  }
  return 数.内贸 && 数.外贸 ? 批分两次交话(数.内贸, 数.外贸) : null;
}
