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
import { 规则开着 } from "./rules";
import { 权限组织 } from "./org";
import { 停用直属下属们 } from "./offboard-scope";
import { 读离职交接批, 带交接痕 } from "./offboard-trace";
import { 能看项目, 权限项目选, 带已加入 } from "./permissions";

/** 交接走、旧上级按 能看项目 不放行的项目编号（关着、且我有停用直属下属时才查；一般个位到几十个） */
export async function 离职交接不放行的项目们(me: { id: string }): Promise<string[]> {
  const org = await 权限组织();
  if (!org) return [];
  const 停用 = 停用直属下属们(org, me.id);
  if (!停用.length) return [];
  if (await 规则开着("按组织看客户")) return [];
  const 交接过 = { kind: "transfer", reason: { startsWith: "离职交接" } };
  const 行们 = await 看全部(() => 分段查(停用, (段) => defaultClient.project.findMany({ where: { creatorId: { in: 段 }, deletedAt: null, logs: { some: 交接过 } }, select: { id: true, ...权限项目选 } })));
  if (!行们.length) return [];
  const 痕 = await 读离职交接批(org, me.id, 行们);
  return 行们.filter((r) => !能看项目({ id: me.id }, 带交接痕(带已加入(r), 痕), org)).map((r) => r.id);
}

/** 并进列表 where 的那一条（没有要挡的 = null）。名单长了分片，每片一个 notIn，守 SQL 参数上限 */
export async function 离职交接不放行条件(me: { id: string }): Promise<Prisma.ProjectWhereInput | null> {
  const ids = await 离职交接不放行的项目们(me);
  if (!ids.length) return null;
  const 条件: Prisma.ProjectWhereInput[] = [];
  for (const 段 of 分片(ids, 400)) 条件.push({ id: { notIn: 段 } });
  return { AND: 条件 };
}
