import type { Prisma } from "@/generated/prisma";
import { 时段of } from "./assign-slot";
import { 刷新公司自定日 } from "@/lib/biz-core/cn-workday";
import { 接收现在 } from "./receive-clock";
import { 有规矩 } from "@/lib/house-rules";
import { 看全部 } from "@/lib/team-scope";
import { 退照记 } from "./assign-skip";
import { 退回补位 } from "@/lib/biz-core/invalid-makeup";
import { 出公海前的入池时刻 } from "@/lib/biz-core/pool-way";
import { 本月已分, 配额of, 满了, 月份 } from "@/lib/biz-core/lead-assign";

/**
 * 恢复出来的客户，分配也算分配（E-666 七，客户 12-01：「恢复也是分配，批量恢复的客户不能全砸给同一个人」）。
 * 公海分配本来不计本月已分（11-18 第 2 题）；但这位客户是「无效 → 恢复有效」之后出的公海，分配就要计入接手人本月已分，
 * 下一位才按已分少的先给。认法：客户这会儿在客户公海里，且最近一次进公海之后有一条 pool-restore 审计。
 * 认的是公海页恢复的两种审计格式：单条记在 entityId，批量记在 detail.ids；按项目计（同一客户名下的项目整包出公海只记一行）。
 * 客户不在客户公海（线索公海里的项目）= false：恢复后被领出公海、项目留在线索公海的，不再多计。
 */
export async function 恢复过要计数(db: Pick<Prisma.TransactionClient, "customerPool" | "auditLog">, customerId: string): Promise<boolean> {
  const 池 = await db.customerPool.findUnique({ where: { customerId }, select: { at: true } });
  if (!池) return false;
  // 不写 entity: "Customer"（这种动作只有客户行）：写了 SQLite 就改走 entity 索引、翻全部客户日志，不走 AuditLog_pool_restore_at_idx（T-0969）
  // 恢复多半是别人（管理员）做的，普通员工读不到别人的日志：放开查，只回算不算（T-1531）
  const n = await 看全部(() => db.auditLog.count({
    where: {
      action: "pool-restore", at: { gte: 池.at },
      OR: [{ entityId: customerId }, { detail: { contains: customerId } }],
    },
  }));
  return n > 0;
}

/**
 * 撤销领取 / 分配重建公海那一行时，at 写哪个时刻（停留天数、公海排序、恢复过要计数 都读它）。依次取：
 * 最近一条 pool-release 留痕（E-978）→ 出公海时记下的公海行原 at（导入直接进公海的没有 pool-release，T-0875）→
 * 最近一次恢复有效的时刻（不晚于这次领取的；原 at 没记下时用，恢复过的再分照样计数）。都没有回 undefined，照旧落当前。
 */
export async function 重建公海时刻(tx: Pick<Prisma.TransactionClient, "customerOwnerLog" | "auditLog">, customerId: string, 领取时刻: Date | undefined): Promise<Date | undefined> {
  const 原进 = await tx.customerOwnerLog.findFirst({ where: { customerId, kind: "pool-release" }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { at: true } });
  if (原进) return 原进.at;
  if (!有规矩("回收站") || !领取时刻) return undefined;
  const 记下的 = await 出公海前的入池时刻(tx, customerId, 领取时刻);
  if (记下的) return 记下的;
  // 同上不写 entity（T-0992）：pool-restore 只有 pool/actions.ts 恢复有效客户 在写，entity 恒为 Customer
  const 恢复 = await tx.auditLog.findFirst({
    where: { action: "pool-restore", at: { lte: 领取时刻 }, OR: [{ entityId: customerId }, { detail: { contains: customerId } }] },
    orderBy: { at: "desc" }, select: { at: true },
  });
  return 恢复?.at;
}

/**
 * 这位客户还在项目公海里的项目：入池最晚的一条（pooledAt），同一刻取 id 较小的。
 * 和公海列表并客户行（unified-pool.ts 并客户池）同一条序。没有回 null，调用方再等本事务补的培育。
 * 要在删公海行、带走项目公海之前调（之后 pooledAt 就空了）。调用方已在 看全部 里。
 */
export async function 仍在项目公海的最晚一条(tx: Pick<Prisma.TransactionClient, "project">, customerId: string): Promise<string | null> {
  const p = await tx.project.findFirst({
    where: { customerId, pooledAt: { not: null } },
    orderBy: [{ pooledAt: "desc" }, { id: "asc" }],
    select: { id: true },
  });
  return p?.id ?? null;
}

/** 开事务前先调：公司自定休息日读好（记恢复分配在事务里同步取时段，不在事务里读库） */
export const 预读恢复时段 = 刷新公司自定日;

/**
 * 公海页分配（分配公海 / 分配公海项目）分恢复过的客户：像整包指定分配一样查满额、写一行 counted=true 的分配记录（月份、方式同 分项目给）。
 * 调用方开事务前要先 await 刷新公司自定日()（这里用同步取时段，不在事务里读库）。
 * 满了回一句原因（调用方当没分到 / 整批拦），没满或不限额返回 null。必须在客户公海那一行删掉之前调。
 * 出参：要事后按这行 id 补项目号时传一个空对象，写下后 行id 有值。不传就不写。返回值仍是原因句或 null，id 不会被当成失败。
 */
export async function 记恢复分配(
  tx: Prisma.TransactionClient,
  a: { 给: string; 操作人: string; 原: string | null; projectId: string | null; way: string; 查额: boolean; /** 这次分配的时刻：和领取行（customerClaim.at）写同一个，撤销时 退公海已分 按它认是哪一次 */ 时刻: Date; /** 同一笔事务里这位接手人已经写下的行数：整批回滚时这几条不算数，话里减掉 */ 本批?: number },
  出参?: { 行id?: string },
): Promise<string | null> {
  const 月 = 月份();
  if (a.查额) {
    const 已分 = await 本月已分(a.给, 月, tx);
    const 配额 = await 配额of(a.给, tx);
    const 本批 = a.本批 ?? 0;
    if (满了(已分, 配额)) return `他这个月已经分了 ${已分 - 本批} 条，配额 ${配额} 条，${本批 ? "这一批分不下" : "分满了"}：找他的上级调配额，或者分给别人`;
  }
  const 行 = await tx.entLeadAssign.create({
    data: { projectId: a.projectId, toUserId: a.给, fromUserId: a.原, byUserId: a.操作人, line: null, kind: "营销", counted: true, month: 月, way: a.way, slot: 时段of(接收现在()), createdAt: a.时刻 },
  });
  if (出参) 出参.行id = 行.id;
  return null;
}

/**
 * 删掉被撤的那条分配记录 = 接手人的已分退回一个（撤了 = 没分过），用掉的判无效待补一并退回待用，那次给停接的人照记的也退回（T-1814，跨月不减）。撤销自动分配、撤销公海分配共用。
 * 按行删，不减计数：行记在哪个月就退哪个月，跨月撤销不碰本月别的数；已经删过的删到 0 行，不多退。在撤销那笔事务里调，没撤成整笔回滚、一个不退
 */
export async function 退已分(tx: Pick<Prisma.TransactionClient, "entLeadAssign" | "entLeadMakeup" | "setting">, 行id: string, 这月 = 月份()): Promise<void> {
  if (!(await tx.entLeadAssign.deleteMany({ where: { id: 行id } })).count) return;
  await 退回补位(tx, [行id]);
  await 退照记(tx, 行id, 这月);
}

/**
 * 撤销公海分配时退回接手人的已分（T-0875）：只认这一次分配写的那行（记恢复分配 的 时刻 = 领取行的 at），
 * 以前撤过没退的旧行、同一批别的客户的行都不动；没恢复过的客户本来就没记，认不到就不退。要在删领取行之前读好 时刻。
 * 每人每月限额关着也退：自动分配照旧按本月已分谁少排，不退他会少派；撤销自动分配也一直是退的
 */
export async function 退公海已分(
  tx: Pick<Prisma.TransactionClient, "entLeadAssign" | "entLeadMakeup" | "project" | "setting">,
  a: { customerId: string; 给: string; 操作人: string; 时刻: Date },
): Promise<void> {
  const 行 = await tx.entLeadAssign.findFirst({
    where: { toUserId: a.给, byUserId: a.操作人, counted: true, createdAt: a.时刻 },
    select: { id: true, projectId: true },
  });
  if (!行) return;
  // 双保险：带项目号的得是这位客户的项目
  if (行.projectId && !(await tx.project.findFirst({ where: { id: 行.projectId, customerId: a.customerId }, select: { id: true } }))) return;
  await 退已分(tx, 行.id);
}
