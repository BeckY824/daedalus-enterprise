/**
 * X³ 的两个查项目工具，这一问是不是「只按名字」问的（T-0803，P-公海-21 / E-881）。
 * 只有只按名字问，才去统一出口（enterprise/pool-line-gate.ts 的 别线项目名）另要别线公海项目的名字；用到别的字段、参数就一个都不列。
 * 名字一旦出现在「按阶段、按金额……」的结果里，就等于说出了它的阶段、金额：换几个数一夹就试出来。
 */
import type { Prisma } from "@/generated/prisma";
import type { BusinessConfig } from "../business-config";
import { 别线项目看得到的列 } from "@/lib/biz-core/pool-line-gate";
import { 并入id们, 排除id们 } from "../pool-name-exception";
import { 项目不在公海 } from "@/lib/project-core/pool-cond";
import { 公海名字例外 } from "@/lib/biz-core/search-keyword";
import { 认字段, type 查询规格 } from "./query";

/** list_projects 里不透露别线项目情况的参数：按名字找、只看公海里的。没登记的参数一律当会透露 */
const 只按名字的参数: ReadonlySet<string> = new Set(["keyword", "pooled"]);
const 没填 = (v: unknown) => v === undefined || v === null || v === "" || v === 0 || v === false;

export const 列项目只按名字 = (args: Record<string, unknown>): boolean => args.pooled === true && Object.entries(args).every(([k, v]) => 没填(v) || 只按名字的参数.has(k));

/** 关键词只比项目名（项目关键词条件 里项目名那一半，公海里号码型名字只认整号），条件里只有名字和 id */
export async function 项目名关键词条件(词: string): Promise<Prisma.ProjectWhereInput> {
  const 例外 = await 公海名字例外("项目", "name", 词);
  return { OR: [{ name: { contains: 词 }, ...排除id们(例外.排除) }, ...并入id们(例外.并入)] };
}

/** query_records「项目」表：筛、排、分组都只用到看得到的列。带关联、带客户页筛选也算用到别的字段 */
export function 查项目只按名字(规格: 查询规格, b: BusinessConfig, 带页面筛选: boolean): boolean {
  if (规格.表 !== "项目" || 规格.关联 || 带页面筛选) return false;
  const 用到 = [...规格.条件.map((c) => c.字段), ...(规格.排序 ? [规格.排序.字段] : []), ...(规格.分组 ? [规格.分组] : [])];
  return 用到.every((f) => 别线项目看得到的列.has(认字段("项目", f, b).列));
}

/** 别线公海客户名下、没进公海的项目：按条件查、判「找到没有」时只留自己负责的。非别 = 非别线公海客户条件 */
export const 项目客户挡 = (非别: Prisma.CustomerWhereInput, userId: string): Prisma.ProjectWhereInput => ({ OR: [{ customer: { is: 非别 } }, { ownerId: userId, ...项目不在公海 }] });
