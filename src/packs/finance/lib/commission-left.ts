/**
 * 离职组员不分提成（Even E-1745）：停用的组员在还没固定的单上份额归零，那份按 分到每人 归项目负责人。
 * 市场成员（市场管理、渠道运营）不算组员，停用了照旧。已固定的提成不经过这里（T-1291）
 */
import type { 只读库 } from "@/lib/pack-db";
import type { Prisma } from "@/generated/prisma";
import { 拆角色, 角色们算市场成员, type 组织 } from "@/lib/enterprise/org-core";
import { 分段查 } from "@/lib/sql-chunk";

/** 从已进组的人里去掉离职组员 */
export async function 去掉离职组员(db: 只读库<"user" | "entMember">, ids: readonly string[]): Promise<Set<string>> {
  const 出 = new Set(ids);
  if (!ids.length) return 出;
  const 停 = (await 分段查([...ids], (段) => db.user.findMany({ where: { id: { in: 段 }, active: false }, select: { id: true } }))).map((u) => u.id);
  if (!停.length) return 出;
  const 角色 = new Map((await 分段查(停, (段) => db.entMember.findMany({ where: { userId: { in: 段 } }, select: { userId: true, bizRole: true } }))).map((m) => [m.userId, m.bizRole]));
  for (const id of 停) if (!角色们算市场成员(拆角色(角色.get(id)))) 出.delete(id);
  return 出;
}

type 库 = Pick<Prisma.TransactionClient, "user" | "entMember">;

/** 改分配时能分给谁：已进组的人；没固定的再去掉离职组员 */
export async function 能分的人(db: 库 & Pick<Prisma.TransactionClient, "projectMember">, projectId: string, 固定了: boolean): Promise<Set<string>> {
  const 进组 = (await db.projectMember.findMany({ where: { projectId, inviteStatus: "JOINED" }, select: { userId: true } })).map((m) => m.userId);
  return 固定了 ? new Set(进组) : 去掉离职组员(db, 进组);
}

/** 提成卡上的组员：看卡权限按进组的人；分提成的人里，没固定的不含离职组员（E-1745） */
export async function 卡上的组员(db: 库, 在组ids: readonly string[], 固定了: boolean, org?: 组织 | null): Promise<{ 进组: Set<string>; 在组: Set<string> }> {
  const 进组 = new Set(在组ids);
  // 组织里已经记着谁停用、停用前什么角色：显示用不再查库（固定、改分配在事务里照查）
  const { 停用的, 离职角色 } = org ?? {};
  if (!固定了 && 停用的 && 离职角色) return { 进组, 在组: new Set(在组ids.filter((id) => !停用的.has(id) || 角色们算市场成员([...(离职角色.get(id) ?? [])]))) };
  return { 进组, 在组: 固定了 ? 进组 : await 去掉离职组员(db, 在组ids) };
}

/** 固定时记下的那位：停用了要标出来；项目换过人，页面带的人名里可能没有，直接读账号 */
export function 固定那位的账号(db: Pick<Prisma.TransactionClient, "user">, id: string) {
  return db.user.findUnique({ where: { id }, select: { name: true, active: true } });
}
