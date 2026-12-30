import type { Prisma, PrismaClient } from "@/generated/prisma";
import { scheduleValue } from "@/lib/schedule-date";
import { dayjs } from "@/lib/utils";
import { 分组, 分组日键, 组名, 每批, type 组 } from "@/lib/plans-groups";

import { 客户显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 公海名打码 } from "@/lib/pool-phone-mask";
/**
 * 跟进计划页一页取多少（2026-10-24 企业版压测）。
 *
 * 原来一次把没做完的计划和待办全取回来、全画成行：企业版 1 万条计划 + 5 千条待办时整页 HTML 5.7 MB，
 * 30 人同时开就排队。现在分两步（原来商机看板也这么做，那一页 10-28 删了）：
 *   1. 轻查询：同一个 where，只取 id、时间、负责人。这一份「全部」交给页面，组头的条数、
 *      「我的 / 全部成员」、「你名下没有；全部成员还有 N 条」都在它上面算，和原来一模一样。
 *   2. 每组只取前 N 条的详情（默认 50；「我的」和「全部成员」两种看法各取前 N），「再看 50 条」加大 N。
 *
 * 全部都取回来了的时候（个人版几乎都是），页面拿到的东西和原来一模一样，不带轻列表。
 * 排序在时间之外加了 id：同一时刻的先后原来由库决定（不稳定），分批时必须稳定，否则翻页会重复、漏行。
 */

const 计划排序: Prisma.FollowPlanOrderByWithRelationInput[] = [{ plannedAt: "asc" }, { id: "asc" }];
const 待办排序: Prisma.TaskOrderByWithRelationInput[] = [{ dueAt: { sort: "asc", nulls: "last" } }, { id: "asc" }];
// 没翻过页、全取回来时照原来的排序（不加 id）：个人版拿到的和原来一个字节都不差
const 原计划排序: Prisma.FollowPlanOrderByWithRelationInput = { plannedAt: "asc" };
const 原待办排序: Prisma.TaskOrderByWithRelationInput = { dueAt: { sort: "asc", nulls: "last" } };

const 计划详情 = {
  // 有 WhatsApp 号的：完成小框的方式默认 WhatsApp（2026-10-17 PR26 手测）
  customer: { select: { ...显名列, salesOwnerId: true, extra: { select: { whatsapp: true } }, pool: { select: { customerId: true } } } },
  owner: { select: { id: true, name: true } },
} satisfies Prisma.FollowPlanInclude;
const 待办详情 = {
  customer: { select: { ...显名列, salesOwnerId: true, pool: { select: { customerId: true } } } },
  owner: { select: { id: true, name: true } },
} satisfies Prisma.TaskInclude;

export type 计划行 = {
  id: string;
  subject: string;
  plannedAt: string;
  plannedHasTime: boolean | null;
  method: string;
  updatedAt: string;
  customerId: string;
  customerName: string;
  有WhatsApp: boolean;
  ownerId: string;
  ownerName: string;
  /** E-1005：客户负责人 / 客户在不在公海，页面判「同事名下的不给勾」用（lib/enterprise/colleague-item.ts） */
  客户负责人id?: string | null;
  客户在公海?: boolean;
  /** 从谁手里接手带来的（原负责人姓名，E-597 四.3）；没换过人的没有这一格 */
  接手自?: string;
  /** 挂的项目编号（T-1360）：服务端给页面前经 带项目字 换成 项目 */
  tagProjectId?: string;
  项目?: string;
  /** 售后回访顺手排的下次回访（E-283）：给哪个交付结清项目排的；普通计划没有这一格 */
  afterSaleProjectId?: string;
  /** 回访计划核得过时去哪（lib/project/after-sale-plan-link.ts 带回访去处，计划页才补） */
  回访去?: string;
};

export type 待办行 = {
  id: string;
  title: string;
  dueAt: string | null;
  dueHasTime: boolean | null;
  updatedAt: string;
  customerId: string;
  customerName: string;
  ownerId: string;
  ownerName: string;
  客户负责人id?: string | null;
  客户在公海?: boolean;
  /** 从谁手里接手带来的（原负责人姓名，E-597 四.3）；没换过人的没有这一格 */
  接手自?: string;
  tagProjectId?: string;
  项目?: string;
};

/** 轻列表的一行：[key, 时间, 负责人在 负责人 里的下标]。先计划后待办，各按库里的顺序 */
export type 轻行 = [string, string | null, number];

export type 计划页 = {
  plans: 计划行[];
  tasks: 待办行[];
  /** 没全取回来时才有：全部未完成事项的轻列表 */
  轻?: 轻行[];
  负责人?: string[];
};

type Db = { followPlan: Pick<PrismaClient["followPlan"], "findMany">; task: Pick<PrismaClient["task"], "findMany"> };

const 成计划 = (p: Prisma.FollowPlanGetPayload<{ include: typeof 计划详情 }>): 计划行 => ({
  id: p.id,
  subject: p.subject,
  plannedAt: scheduleValue(p.plannedAt, p.plannedOn)!,
  plannedHasTime: p.plannedHasTime,
  method: p.method,
  updatedAt: p.updatedAt.toISOString(),
  customerId: p.customer.id,
  customerName: 公海名打码(客户显名(p.customer), !!p.customer.pool),
  有WhatsApp: !!p.customer.extra?.whatsapp?.trim(),
  ownerId: p.owner.id,
  ownerName: p.owner.name,
  客户负责人id: p.customer.salesOwnerId,
  客户在公海: !!p.customer.pool,
  ...(p.carriedFrom ? { 接手自: p.carriedFrom } : {}),
  ...(p.tagProjectId ? { tagProjectId: p.tagProjectId } : {}),
  ...(p.afterSaleProjectId ? { afterSaleProjectId: p.afterSaleProjectId } : {}),
});

const 成待办 = (t: Prisma.TaskGetPayload<{ include: typeof 待办详情 }>): 待办行 => ({
  id: t.id,
  title: t.title,
  dueAt: scheduleValue(t.dueAt, t.dueOn),
  dueHasTime: t.dueHasTime,
  updatedAt: t.updatedAt.toISOString(),
  customerId: t.customer.id,
  customerName: 公海名打码(客户显名(t.customer), !!t.customer.pool),
  ownerId: t.owner.id,
  ownerName: t.owner.name,
  客户负责人id: t.customer.salesOwnerId,
  客户在公海: !!t.customer.pool,
  ...(t.carriedFrom ? { 接手自: t.carriedFrom } : {}),
  ...(t.tagProjectId ? { tagProjectId: t.tagProjectId } : {}),
});

/**
 * 按 key（plan:… / task:…）取详情，只取还没做完的；顺序同轻列表。
 * 稳定排序：加 id 定同一时刻的先后。翻过页（再看到底）时也要加，否则最后一下同一时刻的几条会换位置。
 */
export async function 取详情(db: Db, keys: readonly string[] | "全部", 稳定排序 = keys !== "全部", 额外?: Record<string, unknown> | null): Promise<Pick<计划页, "plans" | "tasks">> {
  const 只要 = (前缀: string): { id?: { in: string[] } } => (keys === "全部" ? {} : { id: { in: keys.filter((k) => k.startsWith(前缀)).map((k) => k.slice(前缀.length)) } });
  const 计划条件 = 只要("plan:");
  const 待办条件 = 只要("task:");
  const [plans, tasks] = await Promise.all([
    计划条件.id?.in.length === 0 ? [] : db.followPlan.findMany({ where: { done: false, ...计划条件, ...带额外(额外) }, orderBy: 稳定排序 ? 计划排序 : 原计划排序, include: 计划详情 }),
    待办条件.id?.in.length === 0 ? [] : db.task.findMany({ where: { done: false, ...待办条件, ...带额外(额外) }, orderBy: 稳定排序 ? 待办排序 : 原待办排序, include: 待办详情 }),
  ]);
  return { plans: plans.map(成计划), tasks: tasks.map(成待办) };
}

/** E-1218：组员只看自己的那一句（team-scope 组员只看自己条件）；没有就不加 */
const 带额外 = (额外?: Record<string, unknown> | null) => (额外 ? { AND: [额外] } : {});

export type 轻项 = { key: string; 时间: string | null; ownerId: string };
/**
 * 轻列表一份：全部未完成事项，和压成 轻 / 负责人 的样子（要给页面时才压，压一次记在这份上）；
 * 分好：分好的组，键是 分组日键 + 谁的（"" 是全部成员），只摆前 N 条用、别改
 */
type 轻份 = { 全部: 轻项[]; 压好?: { 轻: 轻行[]; 负责人: string[] }; 分好?: Map<string, Record<组, 轻项[]>> };

async function 取轻份(db: Db, 额外?: Record<string, unknown> | null): Promise<轻份> {
  const [轻计划, 轻待办] = await Promise.all([
    db.followPlan.findMany({ where: { done: false, ...带额外(额外) }, orderBy: 计划排序, select: { id: true, plannedAt: true, plannedOn: true, ownerId: true } }),
    db.task.findMany({ where: { done: false, ...带额外(额外) }, orderBy: 待办排序, select: { id: true, dueAt: true, dueOn: true, ownerId: true } }),
  ]);
  return {
    全部: [
      ...轻计划.map((p) => ({ key: `plan:${p.id}`, 时间: scheduleValue(p.plannedAt, p.plannedOn), ownerId: p.ownerId })),
      ...轻待办.map((t) => ({ key: `task:${t.id}`, 时间: scheduleValue(t.dueAt, t.dueOn), ownerId: t.ownerId })),
    ],
  };
}

/**
 * 全部未完成事项的轻列表（企业版复盘页「待办」用，P15）：和计划页同一句查询、同一个缓存键，口径不另起一套。
 * 共用时给出的是共用的那份，只读，别改
 */
export async function 未完成轻列表(db: Db, 共用?: <T>(key: string, 算: () => Promise<T>) => Promise<T>, 额外?: Record<string, unknown> | null): Promise<readonly 轻项[]> {
  // 给了额外条件（复盘页按客户建档日截）= 不走共用缓存（缓存那份是不带条件的）
  if (额外) return (await 取轻份(db, 额外)).全部;
  return (共用 ? await 共用("计划页轻列表", () => 取轻份(db)) : await 取轻份(db)).全部;
}

/**
 * `共用`：不限定（lib/team-scope 的 限定的我 是 null：老板、个人版、企业版没开按组织看）时页面传 lib/home-cache.ts 的
 * 缓存着 进来——轻列表不分人、不看日子（分组按「今天」分好也记在这份上，见下面），30 人同一时刻取的是同一份，库一有提交就重取，企业版才开。
 * 2026-10-25 企业版压测：1.5 万条时两句轻查询加拼列表约 33 ms、压成 轻 约 10 ms，每次开页都是白算。
 * 这里不直接引它：本文件还要打进浏览器跑（tests/plans-pager.ui.test.ts），不能带 node:fs。
 * 共用时给出的 轻 / 负责人 是共用的那份（页面只读：压紧或原样交给 PlansView），别改
 */
export async function 取计划页(
  db: Db,
  每组: readonly number[],
  meId: string,
  共用?: <T>(key: string, 算: () => Promise<T>) => Promise<T>,
  额外?: Record<string, unknown> | null,
): Promise<计划页> {
  // 带「组员只看自己」的人一定是限定的人，不走共用缓存（缓存只给不限定的人，所有人同一份）
  const 份 = 共用 && !额外 ? await 共用("计划页轻列表", () => 取轻份(db)) : await 取轻份(db, 额外);
  const { 全部 } = 份;

  // 两种看法各挑每组前 N 条。分组只按「今天」变：共用时同一天的分好记在这份上，30 人同一时刻不再各分一遍
  // （2026-10-25 企业版压测：1.5 万条时两种看法各分一遍约 4 ms，占跟进计划页服务端 CPU 最大的一块）
  // 日键和分组共用同一个「现在」：各取一次的话，零点前后那几毫秒可能一个算昨天、一个算今天，分好的组记错日子
  const now = dayjs();
  const 日键 = 分组日键(now);
  const 分好 = (份.分好 ??= new Map());
  const 要 = new Set<string>();
  for (const 谁 of ["", meId]) {
    const 键 = `${日键}|${谁}`;
    let 组 = 分好.get(键);
    if (!组) 分好.set(键, (组 = 分组(谁 ? 全部.filter((x) => x.ownerId === 谁) : 全部, now)));
    组名.forEach((g, i) => { for (const x of 组[g].slice(0, 每组[i])) 要.add(x.key); });
  }

  // 全都要摆（个人版几乎都是）：照原来那样整取，页面拿到的和原来一模一样；翻过页的照分批时的顺序
  if (要.size === 全部.length) return 取详情(db, "全部", 每组.some((n) => n > 每批), 额外);
  const 详 = await 取详情(db, [...要], undefined, 额外);

  份.压好 ??= (() => {
    const 负责人 = [...new Set(全部.map((x) => x.ownerId))];
    const 下标 = new Map(负责人.map((id, i) => [id, i]));
    return { 轻: 全部.map((x): 轻行 => [x.key, x.时间, 下标.get(x.ownerId)!]), 负责人 };
  })();
  return { ...详, ...份.压好 };
}
