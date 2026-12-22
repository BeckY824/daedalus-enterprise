/**
 * AI 材料和待办、日历里「挂在别线公海项目上的」沟通与计划（T-0803，P-公海-21 / E-881）：X³ 取数、智能总结、战前速览、复盘、待办、日历共用。
 * 判定不在这里：沟通走 pool-line-scope.ts 的 别线沟通给看，项目走 pool-line-view.ts 的 别线沟通项目们。
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { SQL_每段, 分段查, 分片 } from "@/lib/sql-chunk";
import { 项目在公海 } from "@/lib/project/pool-cond";
import { 公海文字打码 } from "./phone-mask";
import type { 谁 } from "./permissions";
import { 别线沟通给看, 收起话 } from "./pool-line-scope";
import { 别线沟通项目们, 非别线公海客户条件, 非别线项目沟通条件 } from "./pool-line-view";

/** 首页 AI 列项目时，别线公海项目那一行除了名字只写这句 */
export const 别线项目说明 = "别业务线的公海项目，只给名字";

type 沟通料 = { id: string; ownerId: string | null; customerId?: string; title?: string; content: string; source?: { text: string | null } | null };

/** 送给模型的沟通：别线的、别人写的整条拿掉，自己写的留下、号码打码；别的行原样。行里没带客户的按 customerId 算 */
export async function AI可读沟通<T extends 沟通料>(me: 谁, 行们: T[], customerId: string): Promise<T[]> {
  const 档 = await 别线沟通给看(me, 行们.map((f) => ({ id: f.id, ownerId: f.ownerId, customerId: f.customerId ?? customerId })));
  if (!档.size) return 行们;
  return 行们.flatMap((f) => {
    const g = 档.get(f.id);
    if (!g) return [f];
    if (收起话(g)) return [];
    return [{ ...f, ...(f.title === undefined ? {} : { title: 公海文字打码(f.title, true) }), content: 公海文字打码(f.content, true), ...(f.source ? { source: { ...f.source, text: 公海文字打码(f.source.text, true) } } : {}) }];
  });
}

/** 这批计划里，同事名下、挂在别线公海项目上的（主题不给）；自己名下的照给（没带 ownerId 的由库里认）。开关没开、不限线的人不查计划 */
export async function 别线计划们(me: 谁, 计划们: readonly { id: string; ownerId?: string }[]): Promise<Set<string>> {
  const 别人的 = 计划们.filter((p) => p.ownerId !== me.id).map((p) => p.id);
  if (!别人的.length || !(await 非别线公海客户条件(me))) return new Set();
  const 挂 = await 看全部(() => 分段查(别人的, (段) => prisma.followPlan.findMany({ where: { id: { in: 段 }, ownerId: { not: me.id }, projectId: { not: null } }, select: { id: true, projectId: true } })));
  if (!挂.length) return new Set();
  // 计划上的项目没有外键：删了的、不在公海也没有公海客户的先去掉，剩下的才判
  const 候选 = await 看全部(() => 分段查([...new Set(挂.map((p) => p.projectId!))], (段) => prisma.project.findMany({ where: { id: { in: 段 }, OR: [项目在公海, { customer: { is: { pool: { isNot: null } } } }] }, select: { id: true } })));
  const 别 = await 别线沟通项目们(me, 候选.map((p) => p.id));
  return new Set(挂.filter((p) => 别.has(p.projectId!)).map((p) => p.id));
}

/** 只取最近几条沟通之前，先把别线公海项目上别人写的排掉，不然占了名额、遮完是空的。并上原来的可见条件；都没有 = null */
export async function 排掉别线沟通(me: 谁, 可见: Prisma.FollowUpWhereInput | null): Promise<Prisma.FollowUpWhereInput | null> {
  const 非别线 = await 非别线项目沟通条件(me);
  return 可见 && 非别线 ? { AND: [可见, 非别线] } : 可见 ?? 非别线;
}

export const 沟通在别线话 = "有跟进，但记在别业务线的公海项目上，内容不显示";

/** 一条都没剩时，是真没跟进过（null），还是都记在别线公海项目上（回这句话，不能说没跟进过）。可见 = 排别线之前的可见条件 */
export async function 沟通全在别线(me: 谁, customerId: string, 可见: Prisma.FollowUpWhereInput | null, 剩: number): Promise<string | null> {
  if (剩 || !(await 非别线公海客户条件(me))) return null;
  return (await prisma.followUp.count({ where: { AND: [{ customerId }, 可见 ?? {}] } })) ? 沟通在别线话 : null;
}

/**
 * 按主题分组、筛、排时用的 where（T-0803）：要遮主题的计划整条排掉，不然分组结果直接列出主题、换着词筛也能试出来。
 * 要遮的太多（一句 SQL 放不下）时 where 不动，id 放在「太多」里，由 排掉这些行 分批排
 */
export async function 排掉遮主题的计划(me: 谁, where: Record<string, unknown>): Promise<{ where: Record<string, unknown>; 太多: string[] }> {
  if (!(await 非别线公海客户条件(me))) return { where, 太多: [] };
  const 别人的 = await prisma.followPlan.findMany({ where: { AND: [where, { ownerId: { not: me.id }, projectId: { not: null } }] }, select: { id: true, ownerId: true } });
  const 遮 = [...(await 别线计划们(me, 别人的))];
  if (遮.length > SQL_每段) return { where, 太多: 遮 };
  for (const 段 of 分片(遮)) where = { AND: [where, { id: { notIn: 段 } }] }; // 到这里最多一段
  return { where, 太多: [] };
}

type 行 = Record<string, unknown>;
type 可查表 = { count: (a: unknown) => Promise<number>; findMany: (a: unknown) => Promise<行[]>; groupBy: (a: unknown) => Promise<行[]> };
type 查参 = { where: object; by: string[]; take?: number; select: object };

/**
 * 不看这些 id 的一张表：id 上千个时 notIn 超 SQLite 参数上限，改成分批查再减。
 * 数和分组 = 全部的减去这些 id 的；取行 = 先按原顺序只取 id，去掉这些再取前几行。只支持 query_records 用到的写法（分组按一列、只计数，主键是 id）
 */
export function 排掉这些行(表: 可查表, ids: readonly string[]): 可查表 {
  const 掉 = new Set(ids);
  const 数of = (r: 行) => (r._count as { _all: number })._all;
  const 键of = (v: unknown) => (v instanceof Date ? v.toISOString() : JSON.stringify(v));
  return {
    async count(a) {
      const { where } = a as 查参;
      const 减 = await 分段查(ids, async (段) => [await 表.count({ where: { AND: [where, { id: { in: 段 } }] } })]);
      return (await 表.count(a)) - 减.reduce((x, n) => x + n, 0);
    },
    async groupBy(a) {
      const q = a as 查参, 列 = q.by[0], 减 = new Map<string, number>();
      for (const r of await 分段查(ids, (段) => 表.groupBy({ ...q, where: { AND: [q.where, { id: { in: 段 } }] } }))) 减.set(键of(r[列]), (减.get(键of(r[列])) ?? 0) + 数of(r));
      return (await 表.groupBy(a)).map((r) => ({ ...r, _count: { _all: 数of(r) - (减.get(键of(r[列])) ?? 0) } })).filter((r) => r._count._all > 0);
    },
    async findMany(a) {
      const q = a as 查参;
      const 留 = (await 表.findMany({ ...q, take: undefined, select: { id: true } })).map((r) => String(r.id)).filter((id) => !掉.has(id)).slice(0, q.take);
      return 分段查(留, (段) => 表.findMany({ where: { id: { in: 段 } }, select: { ...q.select, id: true } }), { 保序: (r) => String(r.id) });
    },
  };
}
