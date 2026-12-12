/**
 * 1212A-70f：离职交接筛选里的「业务线」一项（接口约定见 ~/CRM/wt/70-接口.md）。
 * 业务线要看客户自己的线（标签，标签空按负责人取法），得带组织才判得出，所以不进纯函数 筛中()：服务端在筛中之后再按线筛一遍。
 * 取值：内贸 / 外贸 = 客户的线是这条；未标 = 判不出线（标签空且说不清，或「暂不分配」）。单值。
 * 不依赖 handover-filter.ts 的 整理筛选 是否保留这一项：这里自己从传入的原始对象里取。
 */
import type { 组织 } from "./org-core";
import { 对象的线, type 线行 } from "./owner-same-line-core";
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

/** 这位客户的线合不合筛选里的业务线；没筛业务线 = 合。客户行取自库（不在公海的，在公海的另有公海前负责人，这里不处理） */
export function 线合(行: 线行, f: 线筛选 | null | undefined, org: 组织 | null): boolean {
  const 要 = 取业务线筛(f);
  if (!要 || !org) return true;
  const 线 = 对象的线(行, org);
  return 要 === "未标" ? 线 === null : 线 === 要;
}
