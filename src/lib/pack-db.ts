/**
 * 包拿数据库的入口（解耦，T-1704 丁）：按 lib/pack-tables.ts 的声明收窄类型，没声明的表碰不到、「只看」的表写不了。
 * 只收窄类型：返回的就是 lib/prisma 原来那个对象，可见范围、切换视图只读照旧走那层。
 * 函数体只许是返回：包的文件在模块顶层就调它。
 */
import type { PrismaClient } from "@/generated/prisma";
import { defaultClient, prisma } from "@/lib/prisma";
import type { 包表 } from "@/lib/pack-tables";

type 包 = keyof typeof 包表;
export type 读法 = "findMany" | "findFirst" | "findUnique" | "findFirstOrThrow" | "findUniqueOrThrow" | "count" | "groupBy" | "aggregate";
type 全给<P extends 包> = (typeof 包表)[P]["自己的" | "也写"][number];
type 只读<P extends 包> = Exclude<(typeof 包表)[P]["只看"][number], 全给<P>>;
export type 包库型<P extends 包> = Pick<PrismaClient, 全给<P>> & { readonly [M in 只读<P>]: Pick<PrismaClient[M], 读法> };
/** 只读的底座函数收这个：整个客户端、事务、包库型 都传得进 */
export type 只读库<K extends keyof PrismaClient> = { readonly [M in K]: Pick<PrismaClient[M], 读法 & keyof PrismaClient[M]> };
/** 事务和原始语句绕得过表的声明（事务里的 tx 是整个客户端），要用的单走「带原始」出口 */
type 原始 = Pick<PrismaClient, "$transaction" | "$queryRawUnsafe">;

export function 包库<P extends 包>(_包: P): 包库型<P> {
  return prisma;
}
export function 包库不限范围<P extends 包>(_包: P): 包库型<P> {
  return defaultClient;
}
/** 底座函数要整个客户端（按可见范围认人那几个）：只在调用处当参数传，不拿来写查询 */
export function 整库不限范围(_包: 包): PrismaClient {
  return defaultClient;
}
/** 同上，带可见范围的整个客户端：底座的重算函数要写自己的好几张表。只当参数传 */
export function 整库(_包: 包): PrismaClient {
  return prisma;
}
export function 包库带原始<P extends 包>(_包: P): 包库型<P> & 原始 {
  return prisma;
}
export function 包库不限范围带原始<P extends 包>(_包: P): 包库型<P> & 原始 {
  return defaultClient;
}
