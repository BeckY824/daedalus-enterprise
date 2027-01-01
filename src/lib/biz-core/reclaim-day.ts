/** 项目哪天回收怎么算，和记了沟通后把「再不跟进」的提醒勾掉（从 lib/project/db 拆出来，T-1798） */
import { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 查完再写 } from "@/lib/check-then-write";
import { 字典of, 同名们 } from "@/lib/project-core/nodes";
import { type 组织规则 } from "@/lib/project-core/org-rules";
import { 有规矩 } from "@/lib/house-rules";
import { 不是同号留痕SQL } from "@/lib/project-core/same-number-mark";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 超时回收日, 即将回收, 将回收提醒头, 超时起点, 算回收起点的留痕 } from "@/lib/project-core/timeout";
import { 看全部 } from "@/lib/team-scope";
import { 项目业务线, type 成员线查 } from "@/lib/biz-core/assign-line";

/** 算回收日要的项目列。最近一条留痕不在这里取：用 补回收起点留痕 另取（见下） */
export const 算超时要的 = {
  id: true, name: true, phase: true, node: true, result: true, pooledAt: true, nextStepAt: true, ownerId: true, customerId: true, createdAt: true, bizLine: true,
  // 来源：仅记录用的默认不收（X-147，timeout.ts 超时回收日）
  source: true,
  customer: { select: { lastFollowAt: true, pool: { select: { customerId: true } } } },
} satisfies Prisma.ProjectSelect;

/**
 * 算回收起点认的最近一条留痕（最近一条在前，只要时间；没有 = 空）。
 * 回收跟进：回收起点认的客户最近跟进（售后回访不算，E-318，见 回收认的最近跟进们）；项目回收日 只认这一格，不再回落到 customer.lastFollowAt
 */
export type 回收起点留痕 = { logs: { at: Date }[]; 回收跟进: Date | null };

/** 补回收起点留痕 换得了「客户最近跟进」要的两格（算超时要的、列表 include 都带着）：类型上卡住，带不全的拿不到 回收跟进、进不了 项目回收日 */
export type 带客户最近跟进 = { id: string; customerId: string; customer: { lastFollowAt: Date | null } };

export type 待查项目 = Prisma.ProjectGetPayload<{ select: typeof 算超时要的 }> & 回收起点留痕;

/** 补回收起点留痕 一句查几个项目：IN 里的参数加上条件里的几个，压在 SQLite 一句参数上限（999）以下 */
export const 留痕每批 = 500;

/**
 * 一批项目各自算回收起点认的最近一条留痕：超时自动转那行不算（客户 11-19 第 14 题 B，timeout.ts 算回收起点的留痕），
 * 一句 groupBy（projectId, MAX(at)）走 (projectId, at) 索引，每个项目只回一行。
 * 不写成 select 里 logs 的 where：条件里有「不等于 / 不含」（否定条件），项目一多 Prisma 要把 IN 拆成几句时会直接报错
 * （Query parameter limit exceeded … negation filters … prevent the query from being split），所以这里自己按 留痕每批 拆。
 * 行带着 customerId、customer.lastFollowAt（带客户最近跟进）的顺带给 回收跟进（售后回访撑起来的最近跟进换掉，E-318）；只给 id 的（记沟通前预演）只回 logs。
 * 今 = 调用方的「现在」（夜扫、首页卡传自己的那个；晚于它的沟通不算）。
 * 传进来的项目都已按范围取过，取留痕不再套「谁在看」；db 传 tx 时在事务里读
 */
export async function 补回收起点留痕<T extends 带客户最近跟进>(rows: T[], db?: 留痕库, 今?: Date): Promise<(T & 回收起点留痕)[]>;

export async function 补回收起点留痕<T extends { id: string }>(rows: T[], db?: 留痕库, 今?: Date): Promise<(T & Pick<回收起点留痕, "logs">)[]>;

export async function 补回收起点留痕(rows: readonly { id: string }[], db: 留痕库 = prisma, 今: Date = new Date()): Promise<unknown[]> {
  if (!rows.length) return [];
  const ids = [...new Set(rows.map((r) => r.id))];
  const 最近 = new Map<string, Date | null>();
  for (let i = 0; i < ids.length; i += 留痕每批) {
    const 批 = ids.slice(i, i + 留痕每批);
    const 们 = await 看全部(() => db.projectNodeLog.groupBy({ by: ["projectId"], where: { projectId: { in: 批 }, ...算回收起点的留痕 }, _max: { at: true } }));
    for (const g of 们) 最近.set(g.projectId, g._max.at);
  }
  // 运行时同一把尺：重载里第一种（带客户最近跟进）的行一定过得了这里；只给 id 的不查跟进
  const 带客户 = (r: { id: string }): r is 带客户最近跟进 => {
    const c = r as Partial<带客户最近跟进>;
    return typeof c.customerId === "string" && !!c.customer && typeof c.customer === "object" && "lastFollowAt" in c.customer;
  };
  const 客们 = rows.filter(带客户).map((r) => ({ customerId: r.customerId, lastFollowAt: r.customer.lastFollowAt ?? null }));
  const 换 = 客们.length ? await 回收认的最近跟进们(客们, db, 今) : new Map<string, Date | null>();
  return rows.map((r) => {
    const at = 最近.get(r.id);
    const logs = at ? [{ at }] : [];
    if (!带客户(r)) return { ...r, logs };
    return { ...r, logs, 回收跟进: 换.has(r.customerId) ? 换.get(r.customerId)! : r.customer.lastFollowAt ?? null };
  });
}

export type 留痕库 = { projectNodeLog: Pick<Prisma.TransactionClient["projectNodeLog"], "groupBy" | "findMany"> } & Pick<Prisma.TransactionClient, "$queryRawUnsafe">;

/** SQLite 回来的 MAX(时间)：Prisma 存成毫秒数（reminders-db.ts 一句数 同口径），回来是 number / bigint；万一是字符串也认 */
export const 转时间 = (v: unknown): Date | null => {
  if (v == null) return null;
  if (v instanceof Date) return v;
  const n = typeof v === "number" || typeof v === "bigint" ? Number(v) : /^\d+$/.test(String(v)) ? Number(v) : Date.parse(String(v));
  return Number.isNaN(n) ? null : new Date(n);
};

/**
 * 回收认的最近跟进们 那一句（一批客户一句，tests/perf-85k-indexes.test.ts 钉着计划）：每位取「售后回访最晚一条」和「不算售后回访、不算同号留痕的最晚一条」。
 * 只按 customerId IN 走 (customerId, …) 索引；deletedAt、occurredAt 前加一元加号不让它们挑索引——原来 groupBy 带着 deletedAt IS NULL 和 occurredAt <= 今，
 * 没统计信息的 SQLite 改走 (deletedAt, occurredAt) 整表扫 + 临时 B 树（25 万跟进、500 位一批单句 62ms → 2ms）。同 soft-delete-core.ts 按主键取没删的、scope-sql 跟进数的写法
 */
export const 回收认跟进SQL = (n: number): string =>
  `SELECT f."customerId" AS cid, MAX(CASE WHEN f."afterSale" = 1 THEN f."occurredAt" END) AS sh, ` +
  `MAX(CASE WHEN f."afterSale" = 0 AND ${不是同号留痕SQL("f")} THEN f."occurredAt" END) AS pt ` +
  `FROM "FollowUp" f WHERE f."customerId" IN (${Array.from({ length: n }, () => "?").join(", ")}) AND +f."deletedAt" IS NULL AND +f."occurredAt" <= ? GROUP BY f."customerId"`;

/**
 * 项目超时回收认的「客户最近跟进」（E-318，客户 11-25：售后回访当前不进入超时回收范畴）：
 * 客户的 lastFollowAt 是名下所有沟通里最晚的（含售后回访；客户列表「最近跟进」、客户公海、三态都照它 / 照沟通，不动）。
 * 回收起点这里不认售后回访：交付结清项目上记一条售后回访，同客户在推项目的回收钟不续、「再不跟进」提醒不勾。
 * 只换「最近跟进就是售后回访撑起来的」那几位（售后回访最晚一条不早于 lastFollowAt）：换成不算售后回访、不算同号留痕、没删、不晚于现在的最晚一条，没有 = null。
 * 回：要换的那几位 客户 id → 换成的时间；不在里面的照 lastFollowAt。一批一句（回收认跟进SQL）
 */
export async function 回收认的最近跟进们(客们: readonly { customerId: string; lastFollowAt: Date | null }[], db: Pick<Prisma.TransactionClient, "$queryRawUnsafe"> = prisma, 今: Date = new Date()): Promise<Map<string, Date | null>> {
  const 最近跟进 = new Map<string, Date>();
  for (const c of 客们) if (c.lastFollowAt) 最近跟进.set(c.customerId, c.lastFollowAt);
  const 结果 = new Map<string, Date | null>();
  if (!最近跟进.size) return 结果;
  const cids = [...最近跟进.keys()];
  for (let i = 0; i < cids.length; i += 留痕每批) {
    const 批 = cids.slice(i, i + 留痕每批);
    // 裸 SQL 不过限定层（同 看全部）、不过软删那层：没删在句子里写明。时间参数给毫秒数（Prisma 在 SQLite 里的存法）
    const 行们 = await db.$queryRawUnsafe<{ cid: string; sh: unknown; pt: unknown }[]>(回收认跟进SQL(批.length), ...批, 今.getTime());
    for (const r of 行们) {
      const 售后 = 转时间(r.sh);
      if (售后 && 售后.getTime() >= 最近跟进.get(r.cid)!.getTime()) 结果.set(r.cid, 转时间(r.pt));
    }
  }
  return 结果;
}

/** 一位客户的（项目详情、记沟通前预演回收日用）：同 回收认的最近跟进们 */
export async function 回收认的最近跟进(customerId: string, lastFollowAt: Date | null | undefined): Promise<Date | null> {
  if (!lastFollowAt) return null;
  const 换 = await 回收认的最近跟进们([{ customerId, lastFollowAt }]);
  return 换.has(customerId) ? 换.get(customerId)! : lastFollowAt;
}

/**
 * 超时按项目业务线分两套天数（企业版 11-01 清单 C7）要的成员业务线：老项目没填业务线时按负责人的线（assign-line.ts 项目业务线）。
 * 外贸那套一个节点都没单设 = 线不影响天数，不查库，返回 null；不是企业版也 null
 */
export async function 超时成员线(规则: 组织规则): Promise<成员线查 | null> {
  if (!有规矩("项目") || !Object.keys(规则.超时回收.外贸节点天数 ?? {}).length) return null;
  const 们 = await prisma.entMember.findMany({ select: { userId: true, line: true } });
  return new Map(们.map((m) => [m.userId, { line: m.line }]));
}

/** 超时按哪条线的天数算：企业版 = 项目业务线（填了按填的，老项目按负责人的线，再没有 = 内贸）；别的版本不分线 */
export function 超时线(p: { bizLine?: string | null; ownerId?: string | null }, 成员?: 成员线查 | null): string | null {
  return 有规矩("项目") ? 项目业务线(p, 成员) : null;
}

/**
 * 起点 = 最近一次有人管：建项目、最后一行节点变更 / 转让 / 领取（超时自动转那行不算）、客户上最后一次跟进，取最晚的（timeout.ts）。
 * 客户在客户公海里的不收（企业版第四节）：项目跟着客户，谁领客户谁带走；先收进项目公海就和客户拆开了。
 * 成员 = 超时成员线(规则) 读的（老项目没填业务线按负责人的线）；不传 = 没填的按内贸
 */
export function 项目回收日(规则: 组织规则, p: 待查项目, 成员?: 成员线查 | null): string | null {
  if (p.customer.pool) return null;
  // 客户最近跟进不算售后回访（E-318，补回收起点留痕 换好的 回收跟进；类型上要求一定过了 补回收起点留痕）
  return 超时回收日(规则, p, 超时起点(p.createdAt, p.logs[0]?.at, p.回收跟进), 字典of(有规矩("项目")), 超时线(p, 成员));
}

/**
 * 企业版（11-03 B3-1）：客户上记了跟进（不挂项目）也续了回收时钟（超时起点取客户最近跟进），
 * 名下还在推的项目照 勾掉将回收提醒 再算一遍：回收日推到明天以后的，那条「再不跟进」的提醒跟着勾掉（同项目上记沟通）
 */
export async function 客户跟进后勾掉将回收提醒(customerId: string, now: Date = new Date()): Promise<void> {
  if (!有规矩("项目")) return;
  const 规则 = await 生效组织规则();
  const 们 = await 看全部(() => prisma.project.findMany({ where: { customerId, pooledAt: null, result: null }, select: { id: true, name: true, node: true, ownerId: true, customerId: true } }));
  if (!们.length) return;
  await 查完再写(async (tx) => { for (const p of 们) await 勾掉将回收提醒(tx, 规则, p, now); });
}

/**
 * 企业版（10-27）：记了沟通，回收日往后推了、不再是明天以内，负责人那条「再不跟进」的提醒跟着勾掉。
 * 回收日还在明天以内（如补记一条比起点早的沟通）就不勾：明天那条提醒照样作数；下一步时间不影响回收日（11-18）。按记沟通前的项目名 + 节点找（自动推进可能换了节点）。
 * 换负责人（11-03 A2-3）也调：将回收提醒跟着换人 把提醒交给新负责人、记完转让痕以后按新负责人再算一遍
 */
export async function 勾掉将回收提醒(tx: Prisma.TransactionClient, 规则: 组织规则, p: { id: string; name: string; node: string; ownerId: string; customerId: string }, now: Date): Promise<void> {
  if (!有规矩("项目")) return;
  const 现0 = await 看全部(() => tx.project.findUnique({ where: { id: p.id }, select: 算超时要的 }));
  const 现 = 现0 && (await 补回收起点留痕([现0], tx, now))[0];
  // 没填业务线的按负责人的线算天数（同 超时成员线；外贸没单设天数时不查。事务里用 tx 读，审核 11-18 统计 P2-1）
  const 成员: 成员线查 | null = 现 && Object.keys(规则.超时回收.外贸节点天数 ?? {}).length
    ? new Map([[现.ownerId, { line: (await tx.entMember.findUnique({ where: { userId: 现.ownerId }, select: { line: true } }))?.line ?? null }]])
    : null;
  const 日 = 现 && 项目回收日(规则, 现, 成员);
  if (日 && 即将回收(日, now)) return;
  const 名们 = 同名们(p.node);
  await 看全部(async () => 名们.length > 0 && tx.task.updateMany({
    where: { ownerId: p.ownerId, customerId: p.customerId, done: false, OR: 名们.map((n) => ({ title: { startsWith: 将回收提醒头(p.name, n) } })) },
    data: { done: true, doneAt: now },
  }));
}
