/**
 * 批量操作记录按客户可查（1213A-B3；Even E-1236 五.2、六）。
 *
 * 一次批量操作（进公海 / 领取 / 分配 / 删除 / 标无效 / 改跟进状态……）只写**一条** AuditLog（对象栏放不下几百位，原来一律空着或「一位才写、多位不写」），
 * 涉及的客户 / 项目逐个记进 AuditLogTarget（日志 id + 对象类型 + 对象 id，主键 = 日志 id + 对象 id，索引 = 对象类型 + 对象 id）。
 * 客户详情「历史变更」、按客户查操作记录走这张表，不用再按日志正文模糊找。
 *
 * 做法与量（Even 问「一次几千位时不能拖慢」）：
 * - 每位一行、只有三个短列，不重复存日志正文（对照：每位一条完整 AuditLog 要多存 N 份摘要和明细，翻页统计也会被撑大）；
 * - 按 300 个一段 createMany（3 列 × 300 = 900 个参数，在 SQLite 999 以内），5,000 位 = 17 句、同一连接依次发；用例 tests/ent-audit-targets.test.ts 量了 5,000 位的耗时；
 * - 写失败只记日志、不连累业务（同 recordAudit 的规矩：宁可少一条记录，不能让销售存不上数据）。
 * 只增不改不删；日志本身不与别的表建外键，这里同样不建。
 */
import { 分片, 分段查 } from "@/lib/sql-chunk";
import { 出公海那一行动作 } from "@/lib/pool-exit-row";
import type { AuditLog, Prisma } from "@/generated/prisma";

/** 3 列 × 300 = 900 个参数 */
export const 对象每段 = 300;

type 对象库 = Pick<Prisma.TransactionClient, "auditLogTarget">;

/** 批量日志的对象清单：去空、去重；和日志自己的 entityId 相同的那一位不用再记（按 entityId 本来就查得到） */
export function 整理对象ids(ids: readonly (string | null | undefined)[], 日志entityId?: string | null): string[] {
  const 出 = new Set<string>();
  for (const id of ids) if (typeof id === "string" && id && id !== 日志entityId) 出.add(id);
  return [...出];
}

/** 把一条日志涉及的对象逐个记下来，返回记了几个。调用方在写完日志拿到日志 id 后调；事务里可传 tx */
export async function 写批量对象(db: 对象库, 日志id: string, entity: string, ids: readonly (string | null | undefined)[], 日志entityId?: string | null): Promise<number> {
  const 们 = 整理对象ids(ids, 日志entityId);
  let 写 = 0;
  for (const 段 of 分片(们, 对象每段)) {
    const r = await db.auditLogTarget.createMany({ data: 段.map((entityId) => ({ auditLogId: 日志id, entity, entityId })) });
    写 += r.count;
  }
  return 写;
}

/** 按对象查它涉及的批量日志 id（新的在前不保证：调用方再去 AuditLog 按 id 取并排序） */
export async function 读对象的日志ids(db: Pick<Prisma.TransactionClient, "auditLogTarget">, entity: string, entityId: string): Promise<string[]> {
  const 行们 = await db.auditLogTarget.findMany({ where: { entity, entityId }, select: { auditLogId: true } });
  return 行们.map((r) => r.auditLogId);
}

/**
 * 按客户查操作记录（1213A-B3）：对象栏直接写着这位客户的，加上批量操作对象清单里记着这位客户的，按时间倒序、新的在前。
 * 给客户详情「历史变更」之外的按客户查（核对、客服追「某位客户怎么被分的」）用；只读。
 */
export async function 按客户读操作记录(
  db: Pick<Prisma.TransactionClient, "auditLog" | "auditLogTarget">, customerId: string, 取几条 = 200, 操作人们?: readonly string[],
) {
  // 操作人们：只看这些人做的（销售管理 = 自己 + 下属，同设置 → 操作日志的范围）；不给 = 不限
  const 排 = [{ at: "desc" as const }, { id: "desc" as const }];
  const 直接 = 操作人们
    ? await 分段查(操作人们, (段) => db.auditLog.findMany({ where: { entity: "Customer", entityId: customerId, userId: { in: 段 }, action: { not: 出公海那一行动作 } }, orderBy: 排, take: 取几条 }))
    : await db.auditLog.findMany({ where: { entity: "Customer", entityId: customerId, action: { not: 出公海那一行动作 } }, orderBy: 排, take: 取几条 });
  const 人 = 操作人们 ? new Set(操作人们) : null;
  const 批: AuditLog[] = [];
  for (const 段 of 分片(await 读对象的日志ids(db, "Customer", customerId))) {
    for (const r of await db.auditLog.findMany({ where: { id: { in: 段 } }, orderBy: 排 })) if (!人 || 人.has(r.userId)) 批.push(r);
  }
  const 见 = new Set<string>();
  return [...直接, ...批]
    .filter((r) => (见.has(r.id) ? false : (见.add(r.id), true)))
    .sort((a, b) => b.at.getTime() - a.at.getTime() || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0))
    .slice(0, 取几条);
}
