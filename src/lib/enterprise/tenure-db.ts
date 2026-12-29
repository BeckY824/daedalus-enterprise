/** 成员在职分段的读写（T-1477）：停用记离职日，恢复开新段，资料里改入职日期。停用、恢复的写要在改 User.active 的同一笔事务里调 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { beijingDay } from "@/lib/business-clock";
import { 入职日问题, 排段, 日子转时刻 } from "./tenure";
import { 分段查 } from "@/lib/sql-chunk";

type Db = Prisma.TransactionClient | typeof prisma;

/** 查不到哪天离职的返岗：前段离职日按「入职日前一天」推定，byUserId 记空串。推定的不当「上次离职」给人看、不挡改日期 */
const 推定 = "";
const 前一天 = (日: string) => new Date(日子转时刻(日)!.getTime() - 86_400_000);

/** 停用：给当前段写离职日；没有在职的段，先补一段入职日空的 */
export async function 停用记离职(tx: Db, userId: string, byUserId: string, at = new Date()) {
  const 改 = await tx.entTenure.updateMany({ where: { userId, endAt: null }, data: { endAt: at, byUserId } });
  if (!改.count) await tx.entTenure.create({ data: { userId, startAt: null, endAt: at, byUserId } });
}

/** 上次哪天离职：先看段，老数据没有段的看操作日志，都没有 = 不在表里 */
export async function 上次离职们(db: Db, ids: string[]): Promise<Map<string, Date>> {
  const 出 = new Map<string, Date>();
  if (!ids.length) return 出;
  const 段们 = await 分段查(ids, (段) => db.entTenure.findMany({ where: { userId: { in: 段 }, endAt: { not: null }, byUserId: { not: 推定 } }, select: { userId: true, startAt: true, endAt: true } }));
  for (const d of 排段(段们)) 出.set(d.userId, d.endAt!);
  const 缺 = ids.filter((id) => !出.has(id));
  if (!缺.length) return 出;
  const 日志 = await 分段查(缺, (段) => db.auditLog.findMany({ where: { entity: "User", action: "deactivate", entityId: { in: 段 } }, orderBy: { at: "asc" }, select: { entityId: true, at: true } }));
  for (const l of 日志) if (l.entityId) 出.set(l.entityId, l.at);
  return 出;
}

/** 成员表下发用：停用的人带上次离职日；在职的人带入职日期（null = 没填），上线前恢复过、还没有段的再带恢复过日 */
export async function 成员入职们(users: { id: string; active: boolean }[]) {
  const 停 = users.filter((u) => !u.active).map((u) => u.id), 在 = users.filter((u) => u.active).map((u) => u.id);
  const [离, 段们, 恢] = await Promise.all([
    上次离职们(prisma, 停),
    分段查(在, (段) => prisma.entTenure.findMany({ where: { userId: { in: 段 } }, select: { userId: true, startAt: true, endAt: true } })),
    分段查(在, (段) => prisma.auditLog.findMany({ where: { entity: "User", action: "reactivate", entityId: { in: 段 } }, orderBy: { at: "asc" }, select: { entityId: true, at: true } })),
  ]);
  const 出 = new Map<string, { 上次离职日?: string; 入职日期?: string | null; 恢复过日?: string }>();
  for (const [id, at] of 离) 出.set(id, { 上次离职日: beijingDay(at) });
  for (const id of 在) 出.set(id, { 入职日期: null });
  for (const l of 恢) 出.get(l.entityId!)!.恢复过日 = beijingDay(l.at);
  for (const d of 排段(段们)) 出.set(d.userId, { 入职日期: d.startAt && !d.endAt ? beijingDay(d.startAt) : null });
  return 出;
}

export class 入职日错 extends Error {}

/** 恢复：开一段新的（日 不传 = 今天）。老数据没有段的，离职那段照操作日志一起补、日志里也没有的按推定补，离职前成交的才认得出。
 * 返岗 = false：在职的人第一次填入职日期，没离过职，不推定 */
export async function 恢复开段(tx: Db, userId: string, byUserId: string, 日?: string, now = new Date(), 返岗 = true) {
  const 离职 = (await 上次离职们(tx, [userId])).get(userId) ?? null;
  const 上次离职日 = 离职 && beijingDay(离职);
  const 今天 = beijingDay(now);
  const 入职日期 = 日 ?? 今天;
  const 错 = 入职日问题(入职日期, 上次离职日, 今天);
  if (错) throw new 入职日错(错);
  if ((离职 || 返岗) && !(await tx.entTenure.count({ where: { userId } })))
    await tx.entTenure.create({ data: { userId, startAt: null, endAt: 离职 ?? 前一天(入职日期), byUserId: 离职 ? byUserId : 推定 } });
  await tx.entTenure.create({ data: { userId, startAt: 日子转时刻(入职日期), endAt: null, byUserId } });
  return { 上次离职日, 入职日期 };
}

/** 在职成员改入职日期（null = 清空）。没有段的开一段，日志里有离职的那段一起补 */
export async function 改入职日(tx: Db, userId: string, byUserId: string, 日: string | null, now = new Date()) {
  const 当前 = await tx.entTenure.findFirst({ where: { userId, endAt: null } });
  const 前 = 当前?.startAt ? beijingDay(当前.startAt) : null;
  if (前 === 日) return { 前, 后: 日 };
  if (!当前 && 日) {
    const 返岗 = !!(await tx.auditLog.count({ where: { entity: "User", action: "reactivate", entityId: userId } }));
    await 恢复开段(tx, userId, byUserId, 日, now, 返岗);
  }
  else if (当前) {
    const 离职 = 日 ? (await 上次离职们(tx, [userId])).get(userId) : null;
    const 错 = 日 ? 入职日问题(日, 离职 ? beijingDay(离职) : null, beijingDay(now)) : null;
    if (错) throw new 入职日错(错);
    await tx.entTenure.update({ where: { id: 当前.id }, data: { startAt: 日 ? 日子转时刻(日) : null, byUserId } });
    // 推定的离职日跟着走；中间又真离过职的不动
    if (日 && !离职) await tx.entTenure.updateMany({ where: { userId, byUserId: 推定 }, data: { endAt: 前一天(日) } });
  }
  return { 前, 后: 日 };
}
