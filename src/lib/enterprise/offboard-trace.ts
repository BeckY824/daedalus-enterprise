/**
 * 离职交接痕的读取（T-0565 ②、T-0643）：项目有没有经离职交接从停用创建人名下转走（ProjectNodeLog kind = transfer、原因以「离职交接」开头）。
 * 只有「我是停用创建人的直属上级（市场管理）」才用得到，别的人一律回空、不查库；纯读、不写。
 * 放在单独文件、不引 market-view-db：提醒收件人判定（review-progress-notice / coach-topic-db）要用，而 market-view-db 会绕回节点写入。
 * 带痕的调用方（详情页、费用、列表、提醒收件人）和数据层（offboard-creator.ts 条件）同一口径：交接走的旧上级不再因「下级建的」看到。
 */
import type { Prisma } from "@/generated/prisma";
import { defaultClient } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import type { 组织 } from "./org-core";
import { 是停用直属上级 } from "./offboard-scope";

type 读库 = Pick<Prisma.TransactionClient, "projectNodeLog">;

/** 一个项目：我是创建人（停用者）的直属上级才查库；别的人回空数组（能看项目 那条路径不看它）。db 默认 defaultClient，事务里调传 tx */
export async function 读离职交接自(org: 组织 | null, 我: string, p: { id: string; creatorId: string | null }, db: 读库 = defaultClient): Promise<string[]> {
  if (!org || !是停用直属上级(org, 我, p.creatorId)) return [];
  return (await 看全部(() => db.projectNodeLog.findMany({ where: { projectId: p.id, kind: "transfer", reason: { startsWith: "离职交接" } }, select: { fromOwnerId: true } }))).flatMap((l) => (l.fromOwnerId ? [l.fromOwnerId] : []));
}

/** 一批项目（列表、搜索用）：只对「我是创建人直属上级」的那几行查，一批一次（分段）；没有这样的行不查库。返回 项目编号 → 从谁名下离职交接转走 */
export async function 读离职交接批(org: 组织 | null, 我: string, 行们: readonly { id: string; creatorId: string | null }[], db: 读库 = defaultClient): Promise<Map<string, string[]>> {
  const 出 = new Map<string, string[]>();
  if (!org) return 出;
  const ids = 行们.filter((p) => 是停用直属上级(org, 我, p.creatorId)).map((p) => p.id);
  if (!ids.length) return 出;
  const 痕 = await 看全部(() => 分段查(ids, (段) => db.projectNodeLog.findMany({ where: { projectId: { in: 段 }, kind: "transfer", reason: { startsWith: "离职交接" } }, select: { projectId: true, fromOwnerId: true } })));
  for (const l of 痕) if (l.fromOwnerId) 出.set(l.projectId, [...(出.get(l.projectId) ?? []), l.fromOwnerId]);
  return 出;
}

/** 行 + 它的离职交接痕（批读完再带，同步）：交给 能看项目 / 带已加入 之后的权限项目 */
export const 带交接痕 = <T extends { id: string }>(r: T, 痕们: ReadonlyMap<string, string[]>): T & { 离职交接自: string[] } => ({ ...r, 离职交接自: 痕们.get(r.id) ?? [] });

/** 单个项目：带上它的离职交接痕再交给 能看项目（一个一个判的地方用；一批的用 读离职交接批 + 带交接痕） */
export async function 带交接痕于<T extends { id: string; creatorId: string | null }>(org: 组织 | null, 我: string, p: T, db: 读库 = defaultClient): Promise<T & { 离职交接自: string[] }> {
  return { ...p, 离职交接自: await 读离职交接自(org, 我, p, db) };
}
