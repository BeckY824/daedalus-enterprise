/**
 * AI 材料和待办、日历里「挂在别线公海项目上的」沟通与计划（T-0803，P-公海-21 / E-881）：X³ 取数、智能总结、战前速览、复盘、待办、日历共用。
 * 判定不在这里：沟通走 pool-line-scope.ts 的 别线沟通给看，项目走 pool-line-view.ts 的 别线沟通项目们。
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { SQL_每段, 分段查 } from "@/lib/sql-chunk";
import { 项目在公海 } from "@/lib/project/pool-cond";
import { 公海文字打码 } from "./phone-mask";
import type { 谁 } from "./permissions";
import { 别线沟通给看, 收起话 } from "./pool-line-scope";
import { 别线沟通项目们, 非别线公海客户条件 } from "./pool-line-view";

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

/**
 * 按主题分组、筛、排时用的 where（T-0803）：要遮主题的计划整条排掉，不然分组结果直接列出主题、换着词筛也能试出来。
 * 要遮的太多（一句 SQL 放不下）就只留本人的
 */
export async function 排掉遮主题的计划(me: 谁, where: object): Promise<Prisma.FollowPlanWhereInput> {
  if (!(await 非别线公海客户条件(me))) return where;
  const 别人的 = await prisma.followPlan.findMany({ where: { AND: [where, { ownerId: { not: me.id }, projectId: { not: null } }] }, select: { id: true, ownerId: true } });
  const 遮 = [...(await 别线计划们(me, 别人的))];
  if (!遮.length) return where;
  return { AND: [where, 遮.length > SQL_每段 ? { ownerId: me.id } : { id: { notIn: 遮 } }] };
}
