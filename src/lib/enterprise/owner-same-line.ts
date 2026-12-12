/**
 * 不允许跨业务线当负责人（E-1245-回 01 选 A）的查库那层，一处判定；纯判定在 owner-same-line-core.ts。
 * 签名跟 owner-sales-only.ts 一一对应，每个写入口紧挨着它调一行：
 *   客户跨线问题 / 项目跨线问题 / 交接跨线问题 = 客户分出后只能销售 / 项目分出后只能销售 / 交接分出后只能销售。
 * 公海领取（自己领、重复客户领取）本件不拦，仍由 enterprise.pool_by_line 开关管；公海「分配给某人」照拦。
 * 对象已归接手人的不算「换」，不拦；非企业版（org = null）不拦。
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 权限组织 } from "./org";
import type { 组织 } from "./org-core";
import { 同线话, 对象的线, 接手人的线, 只留同线, type 线名 } from "./owner-same-line-core";

type Db = Prisma.TransactionClient | typeof prisma;

/** 这批客户里和接手人不同线的；放行 = null。点名第一个问题的话 */
export async function 客户跨线问题(userId: string, customerIds: readonly string[], db: Db = prisma, org?: 组织 | null): Promise<string | null> {
  const o = org === undefined ? await 权限组织() : org;
  if (!o || !customerIds.length) return null;
  const 接 = 接手人的线(o, userId);
  const 客户选 = { bizLine: true, salesOwnerId: true, pool: { select: { customerId: true } }, ownerLogs: { where: { kind: "pool-release" }, select: { fromOwnerId: true } } } as const;
  const 行们 = await 分段查([...new Set(customerIds)], (段) => 看全部(() => db.customer.findMany({ where: { id: { in: 段 }, salesOwnerId: { not: userId }, deletedAt: null }, select: 客户选 })));
  for (const c of 行们) {
    const 话 = 同线话(对象的线({ bizLine: c.bizLine, ownerId: c.salesOwnerId, 在公海: !!c.pool, 公海前负责人们: c.ownerLogs.map((l) => l.fromOwnerId) }, o), 接, "客户");
    if (话) return 话;
  }
  return null;
}

export async function 项目跨线问题(userId: string, projectIds: readonly string[], db: Db = prisma, org?: 组织 | null): Promise<string | null> {
  const o = org === undefined ? await 权限组织() : org;
  if (!o || !projectIds.length) return null;
  const 接 = 接手人的线(o, userId);
  const 项目选 = { bizLine: true, ownerId: true, pooledAt: true, logs: { where: { kind: "pool-release" }, select: { fromOwnerId: true } } } as const;
  const 行们 = await 分段查([...new Set(projectIds)], (段) => 看全部(() => db.project.findMany({ where: { id: { in: 段 }, ownerId: { not: userId }, deletedAt: null }, select: 项目选 })));
  for (const p of 行们) {
    const 话 = 同线话(对象的线({ bizLine: p.bizLine, ownerId: p.ownerId, 在公海: !!p.pooledAt, 公海前负责人们: p.logs.map((l) => l.fromOwnerId) }, o), 接, "项目");
    if (话) return 话;
  }
  return null;
}

/** 名下全部：这个人名下的客户 + 项目（没删的）交给 toId */
export async function 交接跨线问题(toId: string, 范围: { 客户?: readonly string[]; 项目?: readonly string[]; 名下全部?: string }, db: Db = prisma, org?: 组织 | null): Promise<string | null> {
  const o = org === undefined ? await 权限组织() : org;
  if (!o) return null;
  let 客户 = [...(范围.客户 ?? [])], 项目 = [...(范围.项目 ?? [])];
  if (范围.名下全部) {
    const [c, p] = await 看全部(() => Promise.all([
      db.customer.findMany({ where: { salesOwnerId: 范围.名下全部, deletedAt: null }, select: { id: true } }),
      db.project.findMany({ where: { ownerId: 范围.名下全部, deletedAt: null }, select: { id: true } }),
    ]));
    客户 = [...客户, ...c.map((x) => x.id)]; 项目 = [...项目, ...p.map((x) => x.id)];
  }
  return (await 客户跨线问题(toId, 客户, db, o)) ?? (await 项目跨线问题(toId, 项目, db, o));
}

/** 离职交接按「名下全部」整包平均移交 / 挑接手人时：候选里哪些人线对得上这批（没给范围 = 不筛）。返回能接的人 id */
export async function 同线能接的人(候选: readonly string[], 范围: { 客户?: readonly string[]; 项目?: readonly string[]; 名下全部?: string }, db: Db = prisma): Promise<string[]> {
  const o = await 权限组织();
  if (!o) return [...候选];
  const 好: string[] = [];
  for (const id of 候选) if (!(await 交接跨线问题(id, 范围, db, o))) 好.push(id);
  return 好;
}



/**
 * 线索分配（新线索指定 / 改分 / 公海分配 / 定时 / 自动，都经 assign-actions 的 分给）这一处：
 * 项目标了内贸 / 外贸 = 按标签；没标：自动分配按这次定的方向（地区 / 电话，总控 12-12：没标或暂不分配才按现行地区、电话判），方向也没有 = 不拦；
 * 手动指定没标 = 按库里取法（项目跨线问题）；标了「暂不分配」的手动指定不拦、自动本来就不进。
 */
export async function 项目目标线(projectId: string, 方向线: 线名 | null, 自动: boolean, db: Db = prisma): Promise<{ 线: 线名 | null; 按库: boolean }> {
  const p = await 看全部(() => db.project.findUnique({ where: { id: projectId }, select: { bizLine: true } }));
  if (p?.bizLine === "内贸" || p?.bizLine === "外贸") return { 线: p.bizLine, 按库: false };
  if (自动) return { 线: 方向线, 按库: false };
  return { 线: null, 按库: p?.bizLine !== "暂不分配" };
}

export async function 项目分配跨线问题(userId: string, projectId: string, 方向线: 线名 | null, 自动: boolean, db: Db = prisma, org?: 组织 | null): Promise<string | null> {
  const o = org === undefined ? await 权限组织() : org;
  if (!o) return null;
  const 目标 = await 项目目标线(projectId, 方向线, 自动, db);
  if (目标.线) return 同线话(目标.线, 接手人的线(o, userId), "项目");
  return 目标.按库 ? 项目跨线问题(userId, [projectId], db, o) : null;
}

/** 自动挑人前：候选只留同线的人（目标线 null 不筛） */
export async function 自动候选只留同线(人们: readonly string[], projectId: string, 方向线: 线名 | null, db: Db = prisma, org?: 组织 | null): Promise<string[]> {
  const o = org === undefined ? await 权限组织() : org;
  if (!o) return [...人们];
  const { 线 } = await 项目目标线(projectId, 方向线, true, db);
  return 只留同线(人们.map((id) => ({ id })), o, 线).map((x) => x.id);
}
