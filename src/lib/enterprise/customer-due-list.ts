import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { dayjs } from "@/lib/utils";
import { 看全部 } from "@/lib/team-scope";
import { calendarDay, calendarDaysBetween } from "@/lib/schedule-date";
import { 星靠前 } from "@/lib/enterprise/customer-star-list";
import type { 星条件键 } from "@/lib/biz-core/customer-star-filter";
import { 名字打码器 } from "@/lib/biz-core/name-mask";
import { 公海文字打码, 在公海的客户们 } from "@/lib/biz-core/phone-mask";
import { 是同号留痕 } from "@/lib/project-core/same-number-mark";
import { 客户沟通汇总 } from "./customer-follow-feed";
import { 待跟们, 待跟客户ids } from "./customer-due";
import { 仅项目客户们 } from "@/lib/biz-core/project-only-customers";
import type { 到期, 抬头 } from "@/lib/next-due";

/** 「我待跟的」默认次序：到期最久的在前（用户自己点了列头就不走这里）。列表页和详情页上下位、接力次序共用；星标排前照旧叠 */
export async function 待跟排序ids(me: string, where: Prisma.CustomerWhereInput, sp: 星条件键): Promise<string[]> {
  const [序, 行] = await Promise.all([待跟们(me), prisma.customer.findMany({ where, select: { id: true } })]);
  const 要 = new Set(行.map((r) => r.id));
  return 星靠前(sp, 序.flatMap((x) => (要.has(x.customerId) ? [x.customerId] : [])));
}

const 到期of = (x: { 日: string; 下一步: string; 另有: number }, 今: string): Omit<到期, "本人"> => ({ 下一步: x.下一步, 过期: Math.max(0, calendarDaysBetween(x.日, 今)), 另有: x.另有 });

/**
 * 只看得到项目、看不到客户的那几位（仅项目）里今天到期或过期的，到期最久在前：客户页「我待跟的」的「仅项目」小列表和个数用。
 * 到期判断同一份 待跟们；不放开客户可见范围，也不进接力。一位「仅项目」客户都没有的人不多查
 */
export async function 仅项目待跟ids(me: { id: string; role?: string | null }): Promise<string[]> {
  const 表 = await 仅项目客户们(me);
  return 表.size ? (await 待跟客户ids(me.id)).filter((id) => 表.has(id)) : [];
}

/** 「我待跟的」这一页每行补「原定」那句。开 = false 原样返回；不另查库（待跟们 请求内同一份），话里的号码按公海、按看的人（T-1099）打码 */
export async function 带到期<T extends { id: string; salesOwnerId: string; pool?: unknown }>(开: boolean, me: string, 行们: T[], 此刻: Date = new Date()): Promise<(T & { 到期?: 到期 })[]> {
  if (!开 || !行们.length) return 行们;
  const 表 = new Map((await 待跟们(me, 此刻)).map((x) => [x.customerId, x]));
  const 今 = calendarDay(此刻), 打 = await 名字打码器(me);
  return 行们.map((r) => {
    const x = 表.get(r.id);
    return x ? { ...r, 到期: { ...到期of(x, 今), 下一步: 打.名(公海文字打码(x.下一步, !!r.pool), r.id), 本人: r.salesOwnerId === me && !r.pool } } : r;
  });
}

/**
 * 接力记沟通框顶上那一行：原定做什么、上次说到哪。看不到这位客户 = null。
 * 「上次」只从客户页「沟通记录」给这个人看的那一页里挑（项目可见、公海打码、收起都在那里判过）；
 * 另外不拿「隐藏接手前」会藏掉的：我负责的项目上、别人记的（同项目页 能隐藏接手前）。那颗钮只在页面上记着，这里一律当藏
 */
export async function 接力抬头(me: { id: string; role: string }, customerId: string, 此刻: Date = new Date()): Promise<抬头 | null> {
  if (!(await prisma.customer.findFirst({ where: { id: customerId }, select: { id: true } }))) return null;
  const [序, 页, 公海, 打] = await Promise.all([待跟们(me.id, 此刻), 客户沟通汇总(me, customerId), 在公海的客户们([customerId]), 名字打码器(me.id)]);
  const 行 = 页.rows.filter((f) => f.type !== "TASK" && f.type !== "REMIND" && !是同号留痕(f.title) && new Date(f.occurredAt) <= 此刻);
  // 只读项目负责人这一格，判藏不藏
  const 挂 = await 看全部(() => 分段查(行.map((f) => f.id), (段) => prisma.followUp.findMany({ where: { id: { in: 段 } }, select: { id: true, projectNode: { select: { project: { select: { ownerId: true, pooledAt: true } } } } } })));
  const 接手前 = new Set(挂.filter((f) => f.projectNode && !f.projectNode.project.pooledAt && f.projectNode.project.ownerId === me.id).map((f) => f.id));
  const 上 = 行.find((f) => !(接手前.has(f.id) && f.ownerId !== me.id));
  const 今 = calendarDay(此刻);
  const 日 = (v: string) => { const d = calendarDay(new Date(v)); return d.slice(0, 4) === 今.slice(0, 4) ? d.slice(5) : d; };
  // 市场视角被遮的比看得到的更新：只说日期，不退回去拿更早那条冒充上次
  const 遮 = 页.被遮 && (!上 || dayjs(页.被遮.最近).isAfter(上.occurredAt)) ? 页.被遮 : null;
  const x = 序.find((y) => y.customerId === customerId);
  return {
    原定: x ? 打.名(公海文字打码(x.下一步, 公海.has(customerId)), customerId) : "",
    上次: 遮 ? `上次 ${日(遮.最近)}：内容看不到` : 上 ? `上次 ${日(上.occurredAt)}：${(上.content || 打.名(上.title, customerId)).replace(/\s+/g, " ").trim() || "只有附件"}` : 行.length ? "接手后还没有沟通" : "还没有沟通记录",
  };
}
