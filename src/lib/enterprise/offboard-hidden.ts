/**
 * 「按组织看客户」关着时，离职交接走了的项目对旧上级（停用创建人的直属上级，市场管理）不再出现在各列表 / 问数里（T-0718）。
 *
 * 为什么只在关着时加：开着时数据层（visibility.ts 停用建 + offboard-creator.ts 条件）本来就不放行交接走的；关着时数据层不限定，
 * 只靠详情 / 全局搜索的 能看项目（带交接痕）挡，项目页关键词列表、AI 问数（MCP 同一批工具）漏了这一道。
 * 判定不另写一套：直接用 能看项目（带交接痕）——和详情、全局搜索同一个函数，别的路径放行的（接手人是自己、自己的下属等）照旧列。
 * 开着（c2 现状）、不是企业版、没有停用直属下属：直接回 null，不查库，对现状零变化。
 */
import type { Prisma } from "@/generated/prisma";
import { defaultClient } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分片, 分段查 } from "@/lib/sql-chunk";
import { 规则开着 } from "@/lib/biz-core/rules";
import { 权限组织 } from "@/lib/biz-core/org";
import { 停用直属下属们 } from "@/lib/biz-core/offboard-scope";
import { 交接痕条件 } from "@/lib/offboard-creator";
import { 读离职交接批, 带交接痕 } from "@/lib/biz-core/offboard-trace";
import { 能看项目, 权限项目选, 带已加入 } from "@/lib/biz-core/permissions";

/** 并进 where 的名单最多放多少个 id：SQLite 一句 999 个参数，留足余量给同一句里别的条件（关键词、阶段、各自的分片） */
export const 名单上限 = 300;

/**
 * 我（停用直属下属的上级）名下「交接走」的候选（停用创建人建、有离职交接痕、没删）里，按 能看项目 放行与不放行的两份编号。
 * 关着、且我有停用直属下属、且候选非空才查；一般个位到几十个。其余情况 = null
 */
async function 候选分两份(me: { id: string }): Promise<{ 停用: string[]; 不放行: string[]; 放行: string[] } | null> {
  const org = await 权限组织();
  if (!org) return null;
  const 停用 = 停用直属下属们(org, me.id);
  if (!停用.length) return null;
  if (await 规则开着("按组织看客户")) return null;
  const 行们 = await 看全部(() => 分段查(停用, (段) => defaultClient.project.findMany({ where: { creatorId: { in: 段 }, deletedAt: null, logs: { some: 交接痕条件() } }, select: { id: true, ...权限项目选 } })));
  if (!行们.length) return null;
  const 痕 = await 读离职交接批(org, me.id, 行们);
  const 不放行: string[] = [], 放行: string[] = [];
  for (const r of 行们) (能看项目({ id: me.id }, 带交接痕(带已加入(r), 痕), org) ? 放行 : 不放行).push(r.id);
  return { 停用, 不放行, 放行 };
}

/**
 * 并进列表 / 问数 where 的那一条（没有要挡的 = null，调用方不加条件、不多一查）。参数个数不随项目数增长（SQLite 一句 999 的上限，F-057 同路径）：
 *   挡的名单（不放行）和放行的名单取短的一份写，各自不超过 名单上限（300）——
 *   ① 不放行 ≤ 上限且不比放行长：`id notIn 不放行`；
 *   ② 否则放行 ≤ 上限：`NOT { 创建人在停用直属下属、有离职交接痕 } 或 id in 放行`（候选整体挡、放行的捞回来；参数 = 停用人数 + 放行个数）；
 *   ③ 两份都超上限（各超 300 个交接走的项目，不是正常数据）：只写 `NOT { 候选 }`，候选里放行的那些也一并先挡。
 *      取舍：宁可少列几个（放行的那批在详情页、全局搜索里仍点得开）、也不漏挡交接走的；不静默——名单这么长说明数据不对劲，留一行 warn 方便查。
 * 停用直属下属人数本身超 999 时 ② ③ 的 `creatorId in` 会 P2029，响着报错、不会悄悄漏挡（一个人手下几百个停用直属，现实里没有）
 */
export async function 离职交接不放行条件(me: { id: string }): Promise<Prisma.ProjectWhereInput | null> {
  const 两份 = await 候选分两份(me);
  if (!两份 || !两份.不放行.length) return null;
  const { 停用, 不放行, 放行 } = 两份;
  // 下面三处按 分片(…, 名单上限) 写：①② 的名单都已守在上限内，各只有一片（停用人数过上限才多片，参数数 = 停用人数）；三处同一个写法也守着 sql-chunk-guard
  if (不放行.length <= 名单上限 && (不放行.length <= 放行.length || 放行.length > 名单上限)) {
    const 并: Prisma.ProjectWhereInput[] = [];
    for (const 段 of 分片(不放行, 名单上限)) 并.push({ id: { notIn: 段 } });
    return { AND: 并 };
  }
  const 在停用: Prisma.ProjectWhereInput[] = [];
  for (const 段 of 分片(停用, 名单上限)) 在停用.push({ creatorId: { in: 段 } });
  const 候选: Prisma.ProjectWhereInput = { AND: [{ OR: 在停用 }, { logs: { some: 交接痕条件() } }] };
  if (放行.length > 名单上限) console.warn(`离职交接挡：交接走 ${不放行.length} 个、放行 ${放行.length} 个，都超 ${名单上限}，按「候选整体先挡」写（放行的也不列）`);
  if (!放行.length || 放行.length > 名单上限) return { NOT: 候选 };
  const 放回: Prisma.ProjectWhereInput[] = [];
  for (const 段 of 分片(放行, 名单上限)) 放回.push({ id: { in: 段 } });
  return { OR: [{ NOT: 候选 }, ...放回] };
}
