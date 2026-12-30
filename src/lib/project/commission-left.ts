/**
 * 离职组员不分提成（Even E-1745）：停用的组员在还没固定的单上份额归零，那份按 分到每人 归项目负责人。
 * 市场成员（市场管理、渠道运营）不算组员，停用了照旧。已固定的提成不经过这里（T-1291）
 */
import type { Prisma } from "@/generated/prisma";
import { 拆角色, 角色们算市场成员 } from "@/lib/enterprise/org-core";

/** 从已进组的人里去掉离职组员 */
export async function 去掉离职组员(db: Pick<Prisma.TransactionClient, "user" | "entMember">, ids: readonly string[]): Promise<Set<string>> {
  const 出 = new Set(ids);
  if (!ids.length) return 出;
  const 停 = (await db.user.findMany({ where: { id: { in: [...ids] }, active: false }, select: { id: true } })).map((u) => u.id);
  if (!停.length) return 出;
  const 角色 = new Map((await db.entMember.findMany({ where: { userId: { in: 停 } }, select: { userId: true, bizRole: true } })).map((m) => [m.userId, m.bizRole]));
  for (const id of 停) if (!角色们算市场成员(拆角色(角色.get(id)))) 出.delete(id);
  return 出;
}
