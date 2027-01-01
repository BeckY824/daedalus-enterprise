import { prisma, defaultClient } from "@/lib/prisma";
import { 数得进红数, 数得进红数SQL } from "@/lib/enterprise/finance-off";
import type { Prisma } from "@/generated/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 读的我 } from "@/lib/team-scope";
import { 今天界线, type 提醒项 } from "@/lib/reminders";
import { 有规矩 } from "@/lib/house-rules";
import { 在看已删 } from "@/lib/enterprise/soft-delete-core";
import { 进行中有下一步 } from "@/lib/project-core/next-step-time";

import { 客户显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 公海名打码 } from "@/lib/enterprise/phone-mask";
/**
 * 某人名下还没做的跟进计划和待办，摊成 算提醒() 要的样子。
 *
 * **Dock 上的数、左栏「跟进」上的数、手机顶栏铃铛上的数都从这里来**——同一个人、同一份查询、同一个 算提醒()。
 * 三处原来各算各的（铃铛数的是全部没做完的待办，Dock 数的是逾期 + 今天的计划和待办），
 * 人在 Dock 上看见 1、打开应用找不到那个 1 在哪儿（2026-09-29 用户报的）。
 */
export async function 取提醒项(ownerId: string): Promise<提醒项[]> {
  const [plans, tasks] = await Promise.all([
    prisma.followPlan.findMany({
      where: { done: false, ownerId },
      select: { id: true, subject: true, plannedAt: true, plannedOn: true, plannedHasTime: true, method: true, customer: { select: { ...显名列, pool: { select: { customerId: true } } } } },
    }),
    prisma.task.findMany({
      where: { done: false, ownerId },
      select: { id: true, title: true, dueAt: true, dueOn: true, dueHasTime: true, customer: { select: { ...显名列, pool: { select: { customerId: true } } } } },
    }),
  ]);
  return [
    ...plans.map((p) => ({ id: p.id, kind: "plan" as const, 标题: p.subject, 时间: p.plannedAt, 日历日: p.plannedOn, 明确钟点: p.plannedHasTime, customerId: p.customer.id, 客户: 公海名打码(客户显名(p.customer), !!p.customer.pool), 方式: p.method })),
    ...tasks.map((t) => ({ id: t.id, kind: "task" as const, 标题: t.title, 时间: t.dueAt, 日历日: t.dueOn, 明确钟点: t.dueHasTime, customerId: t.customer.id, 客户: 公海名打码(客户显名(t.customer), !!t.customer.pool) })),
  ];
}

/**
 * 首页待办抽屉要列的那几条（T-1092 审后修）：本人没做完的计划和待办各按到期先后取前 limit 条、合起来再取前 limit 条（没排时间的排最后），
 * 不整份拉回来。相关客户 = 本次对话提到的客户，他们名下本人的另取一遍，排在后面也带回来。
 * 带上公海标记，能不能勾由调用方批量判
 */
export async function 取首页提醒项(ownerId: string, limit: number, 相关客户: string[] = [], now = new Date()): Promise<(提醒项 & { 在公海: boolean; tagProjectId?: string | null })[]> {
  const 客 = { select: { ...显名列, pool: { select: { customerId: true } } } } as const;
  const 取 = async (限: { customerId?: Prisma.StringFilter } = {}, 加: { plan?: Prisma.FollowPlanWhereInput; task?: Prisma.TaskWhereInput } = {}) => {
    const where = { done: false, ownerId, ...限 };
    const [plans, tasks] = await Promise.all([
      prisma.followPlan.findMany({ where: { ...where, ...加.plan }, orderBy: [{ plannedAt: "asc" }, { id: "asc" }], take: limit, select: { id: true, tagProjectId: true, subject: true, plannedAt: true, plannedOn: true, plannedHasTime: true, customer: 客 } }),
      prisma.task.findMany({ where: { ...where, ...加.task }, orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }, { id: "asc" }], take: limit, select: { id: true, tagProjectId: true, title: true, dueAt: true, dueOn: true, dueHasTime: true, customer: 客 } }),
    ]);
    const 项 = (c: (typeof plans)[number]["customer"]) => ({ customerId: c.id, 客户: 公海名打码(客户显名(c), !!c.pool), 在公海: !!c.pool });
    return [
      ...plans.map((p) => ({ id: p.id, kind: "plan" as const, tagProjectId: p.tagProjectId, 标题: p.subject, 时间: p.plannedAt as Date | null, 日历日: p.plannedOn, 明确钟点: p.plannedHasTime, ...项(p.customer) })),
      ...tasks.map((t) => ({ id: t.id, kind: "task" as const, tagProjectId: t.tagProjectId, 标题: t.title, 时间: t.dueAt, 日历日: t.dueOn, 明确钟点: t.dueHasTime, ...项(t.customer) })),
    ].sort((a, b) => (a.时间?.getTime() ?? Number.MAX_SAFE_INTEGER) - (b.时间?.getTime() ?? Number.MAX_SAFE_INTEGER)).slice(0, limit);
  };
  // 今天到期的另取一批（同样上限）：逾期超过上限时，最早那批里一条今天的都没有
  const [前, 今, 相关] = await Promise.all([取(), 取({}, 今天到期(now)), 分段查(相关客户, (段) => 取({ customerId: { in: 段 } }))]);
  return [...new Map([...前, ...今, ...相关].map((x) => [x.id, x])).values()];
}

/** 今天到期的计划 / 待办：有原日历日的按日历日比，没有的（空串当没有）按时间比 */
function 今天到期(now: Date): { plan: Prisma.FollowPlanWhereInput; task: Prisma.TaskWhereInput } {
  const { 今天开始, 明天开始, 今天串 } = 今天界线(now);
  return {
    plan: { OR: [{ plannedOn: 今天串 }, { OR: [{ plannedOn: null }, { plannedOn: "" }], plannedAt: { gte: 今天开始, lt: 明天开始 } }] },
    task: { dueAt: { not: null }, OR: [{ dueOn: 今天串 }, { OR: [{ dueOn: null }, { dueOn: "" }], dueAt: { gte: 今天开始, lt: 明天开始 } }] },
  };
}

/** 本人没做完的计划和待办一共几条 */
export async function 数本人没做完(ownerId: string): Promise<number> {
  const where = { done: false, ownerId };
  const [a, b] = await Promise.all([prisma.followPlan.count({ where }), prisma.task.count({ where })]);
  return a + b;
}

/** 本人计划和待办里逾期、今天到期的条数，不含项目下一步：首页「待办 N」的数字颜色和抽屉里列的是同一批 */
export async function 数本人到期(ownerId: string, now = new Date()): Promise<{ 逾期: number; 今天: number }> {
  const { 今天开始, 今天串 } = 今天界线(now);
  const 今 = 今天到期(now);
  // 算提醒() 里空串的日历日当没有：按时间算
  const [a, b, c, d] = await Promise.all([
    prisma.followPlan.count({ where: { done: false, ownerId, OR: [{ plannedOn: { gt: "", lt: 今天串 } }, { OR: [{ plannedOn: null }, { plannedOn: "" }], plannedAt: { lt: 今天开始 } }] } }),
    prisma.task.count({ where: { done: false, ownerId, dueAt: { not: null }, OR: [{ dueOn: { gt: "", lt: 今天串 } }, { OR: [{ dueOn: null }, { dueOn: "" }], dueAt: { lt: 今天开始 } }] } }),
    prisma.followPlan.count({ where: { done: false, ownerId, ...今.plan } }),
    prisma.task.count({ where: { done: false, ownerId, ...今.task } }),
  ]);
  return { 逾期: a + b, 今天: c + d };
}

/**
 * 只要 逾期 / 今天 两个数时（左栏「跟进」上的红数字）：在库里数，不把这个人没做的计划和待办全拉回来。
 * layout 每个页面都走一遍，企业版业务员名下动辄几千条，整份拉回来光解析就几十毫秒。
 * 口径和 算提醒(取提醒项()) 一样（tests/reminder-count.test.ts 对拍）：有原日历日的按日历日比，没有的按时间比，没排时间的不算
 */
export async function 数提醒(ownerId: string, now = new Date()): Promise<{ 逾期: number; 今天: number; 项目: number }> {
  const { 逾期, 今天, 项目 } = await 数角标(ownerId, false, now);
  return { 逾期, 今天, 项目 };
}

/**
 * 左栏的角标一句数完（4 核提速 1c 第 4 条，11-16）：跟进的 逾期 / 今天（计划、待办各两个数）+ 铃铛上的未读通知数（带通知 = true 时）。
 * 原来是 4 句 count（每句都带限定层加的「客户没删」）+ 1 句未读通知，layout 每个页面都走一遍；现在名下这人在读的范围里时是 1 句裸 SQL。
 * 口径和原来逐项一样（tests/badge-count-one-query.test.ts 对拍老实现）：
 *   - 数的是自己名下的：钩子给计划 / 待办加的那句（负责人在范围里 OR 客户看得到）对它恒真，所以原来就包在 看全部 里数，
 *     剩下的只有软删那层（企业版、不在 看已删() 里）补的「客户没删」——裸 SQL 照抄这一层；
 *   - 名下这人不在读的范围里（没认出的人）才照旧走带限定的 4 句 count（范围条件太多，不手写）；
 *   - 未读通知：EntNotice 不挂客户、不在范围表里、也不跟软删走，原来那句就只有 userId + readAt IS NULL
 */
export async function 数角标(ownerId: string, 带通知: boolean, now = new Date()): Promise<{ 逾期: number; 今天: number; 项目: number; 通知未读: number | undefined }> {
  const 读 = await 读的我(defaultClient);
  const 恒真 = !读 || (typeof 读 === "string" ? 读 === ownerId : 读.includes(ownerId));
  if (恒真) return 一句数(ownerId, now, 带通知);
  const [数, 通知未读] = await Promise.all([照数(ownerId, now), 带通知 ? prisma.entNotice.count({ where: { userId: ownerId, readAt: null, ...数得进红数() } }) : undefined]);
  return { ...数, 通知未读 };
}

async function 一句数(ownerId: string, now: Date, 带通知: boolean): Promise<{ 逾期: number; 今天: number; 项目: number; 通知未读: number | undefined }> {
  const { 今天开始, 明天开始, 今天串 } = 今天界线(now);
  // 软删那层（enterprise/soft-delete-core.ts 去掉已删）：计划、待办挂的客户没进回收站。不是企业版、或在 看已删() 里，原来也不加
  const 数项目 = 有规矩("跟进");
  const 未删 = (表: string) => (数项目 && !在看已删() ? ` JOIN "Customer" c ON c.id = ${表}."customerId" AND c."deletedAt" IS NULL` : "");
  // Prisma 在 SQLite 里把 DateTime 存成毫秒数：参数也给毫秒数。空串的日历日当没有（同 算提醒()）
  const 开 = 今天开始.getTime(), 明 = 明天开始.getTime();
  /*
    T-0560 联动-A：企业版再加「我负责的进行中有下一步的项目」两个数（同一句 SQL，不多一次往返、不读行）。
    库里 nextStepAt 北京 00:00 的老数据按当天 08:30 算，而 08:30 与 00:00 在同一个北京日历日，日历日分组（逾期 = 早于今天、今天 = 今天）与日程页「项目下一步」分组同口径，
    所以直接比 [今天开始, 明天开始) 即可，北京 00:00–08:30 不会多算逾期。条件 = 进行中有下一步（result / pooledAt 空、有 nextStepAt）+ 没软删的项目 + 客户不在公海（P-看-03 个人视角不含公海，同 F-085）。
    在 看已删() 里不加 deletedAt 条件，但「待确认共享」借的软删仍排除（同 soft-delete-core 去掉待确认）。
    「其中项目」（欢迎句要写）= 项目的 逾期 + 今天，单独带出
  */
  const 项目段 = 数项目
    ? `(SELECT COUNT(CASE WHEN x."nextStepAt" < ? THEN 1 END) AS overdue, COUNT(CASE WHEN x."nextStepAt" >= ? AND x."nextStepAt" < ? THEN 1 END) AS today ` +
      `FROM "Project" x WHERE x."ownerId" = ? AND x."result" IS NULL AND x."pooledAt" IS NULL AND x."nextStepAt" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "CustomerPool" cp WHERE cp."customerId" = x."customerId")` +
      (在看已删() ? ` AND (x."deletedAt" IS NULL OR NOT EXISTS (SELECT 1 FROM "EntShareConfirm" s WHERE s."projectId" = x."id" AND s."state" IN ('待确认', '已拒绝', '已作废')))` : ` AND x."deletedAt" IS NULL`) + `) j`
    : `(SELECT 0 AS overdue, 0 AS today) j`;
  const 项目值 = 数项目 ? [开, 开, 明, ownerId] : [];
  const 关 = 数得进红数SQL();
  const sql =
    `SELECT p.overdue + j.overdue AS a, t.overdue AS b, p.today + j.today AS c, t.today AS d, j.overdue + j.today AS e${带通知 ? ", n.n AS n" : ""} FROM ` +
    `(SELECT COUNT(CASE WHEN (x."plannedOn" > '' AND x."plannedOn" < ?) OR ((x."plannedOn" IS NULL OR x."plannedOn" = '') AND x."plannedAt" < ?) THEN 1 END) AS overdue, ` +
    `COUNT(CASE WHEN x."plannedOn" = ? OR ((x."plannedOn" IS NULL OR x."plannedOn" = '') AND x."plannedAt" >= ? AND x."plannedAt" < ?) THEN 1 END) AS today ` +
    `FROM "FollowPlan" x${未删("x")} WHERE x."done" = 0 AND x."ownerId" = ?) p, ` +
    `(SELECT COUNT(CASE WHEN (x."dueOn" > '' AND x."dueOn" < ?) OR ((x."dueOn" IS NULL OR x."dueOn" = '') AND x."dueAt" < ?) THEN 1 END) AS overdue, ` +
    `COUNT(CASE WHEN x."dueOn" = ? OR ((x."dueOn" IS NULL OR x."dueOn" = '') AND x."dueAt" >= ? AND x."dueAt" < ?) THEN 1 END) AS today ` +
    `FROM "Task" x${未删("x")} WHERE x."done" = 0 AND x."ownerId" = ? AND x."dueAt" IS NOT NULL) t` +
    `, ${项目段}` +
    (带通知 ? `, (SELECT COUNT(*) AS n FROM "EntNotice" WHERE "userId" = ? AND "readAt" IS NULL${关.sql}) n` : "");
  const 值 = [今天串, 开, 今天串, 开, 明, ownerId, 今天串, 开, 今天串, 开, 明, ownerId, ...项目值, ...(带通知 ? [ownerId, ...关.参] : [])];
  const [r] = await prisma.$queryRawUnsafe<{ a: bigint | number; b: bigint | number; c: bigint | number; d: bigint | number; e: bigint | number; n?: bigint | number }[]>(sql, ...值);
  return { 逾期: Number(r.a) + Number(r.b), 今天: Number(r.c) + Number(r.d), 项目: Number(r.e), 通知未读: 带通知 ? Number(r.n) : undefined };
}

/** 带限定的老数法：4 句 count。名下这人不在读的范围里时用；也是 一句数 的对拍基准 */
export async function 照数(ownerId: string, now: Date): Promise<{ 逾期: number; 今天: number; 项目: number }> {
  const { 今天开始, 明天开始 } = 今天界线(now);
  const 到期 = await 数本人到期(ownerId, now);
  // 项目下一步（T-0560）：和 一句数 同口径；带限定的 prisma 自己补范围与软删
  const [e, f] = 有规矩("跟进")
    ? await Promise.all([
        prisma.project.count({ where: { ...进行中有下一步, ownerId, customer: { pool: { is: null } }, nextStepAt: { lt: 今天开始 } } }),
        prisma.project.count({ where: { ...进行中有下一步, ownerId, customer: { pool: { is: null } }, nextStepAt: { gte: 今天开始, lt: 明天开始 } } }),
      ])
    : [0, 0];
  return { 逾期: 到期.逾期 + e, 今天: 到期.今天 + f, 项目: e + f };
}
