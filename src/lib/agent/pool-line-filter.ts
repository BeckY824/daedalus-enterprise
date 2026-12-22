/**
 * X³ 查项目时，别线公海项目什么时候还能列出名字（T-0803，P-公海-21 / E-881）。
 * 只给名的项目，名字一旦出现在「按阶段、按金额……」的结果里，就等于说出了它的阶段、金额：换几个数一夹就试出来。
 * 所以筛选、排序、分组只要用到下面白名单以外的字段，别线公海项目就不列（公海页同一个做法，unified-pool-sql.ts「用了字段筛选别线整段不出」）。
 */
import type { Prisma } from "@/generated/prisma";
import type { BusinessConfig } from "../business-config";
import { 非别线项目条件 } from "../enterprise/pool-line-view";
import { 认字段, type 查询规格 } from "./query";

/** 别线公海项目本来就看得到的（只写在这一处）。默认从严：没登记的字段、参数一律当看不到，新加字段不用来改这里 */
export const 别线项目看得到的 = {
  /** query_records「项目」表的列 */
  列: new Set(["name"]),
  /** list_projects 的参数：按名字找、只看公海里的 */
  参数: new Set(["keyword", "pooled"]),
} as const;

const 没填 = (v: unknown) => v === undefined || v === null || v === "" || v === 0 || v === false;

/** list_projects 只看公海里的时要并上的 where；null = 不加（只按名字找、开关关着、不限线的人） */
export async function 列项目别线挡(userId: string, args: Record<string, unknown>): Promise<Prisma.ProjectWhereInput | null> {
  if (args.pooled !== true || Object.entries(args).every(([k, v]) => 没填(v) || 别线项目看得到的.参数.has(k))) return null;
  return 非别线项目条件(userId);
}

/**
 * query_records「项目」表要并上的 where；null = 不加。带关联、带客户页筛选也算用到别的字段。
 * 客户在别线公海、项目没进公海、自己就是项目负责人的照旧列（行里本来也只给名字，他自己的项目没有什么可试的）
 */
export function 查项目别线挡(userId: string, 规格: 查询规格, b: BusinessConfig, 带页面筛选: boolean, 非别线客户: Prisma.CustomerWhereInput | null, 非别线项目: Prisma.ProjectWhereInput | null): Prisma.ProjectWhereInput | null {
  if (规格.表 !== "项目" || !非别线客户) return null;
  const 用到 = [...规格.条件.map((c) => c.字段), ...(规格.排序 ? [规格.排序.字段] : []), ...(规格.分组 ? [规格.分组] : [])];
  if (!规格.关联 && !带页面筛选 && 用到.every((f) => 别线项目看得到的.列.has(认字段("项目", f, b).列))) return null;
  return { OR: [{ AND: [{ customer: { is: 非别线客户 } }, 非别线项目 ?? {}] }, { ownerId: userId, pooledAt: null }] };
}
