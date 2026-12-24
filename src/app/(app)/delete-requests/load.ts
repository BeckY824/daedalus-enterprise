/** 处理页和首页进口要的数（T-1025）。开关关着回 null / 空：页面不开、首页不画。时间在这里写成北京时间的字 */
import { beijingWallIso } from "@/lib/business-clock";
import { 处理页看谁的, 能处理删除申请, 待处理的删除申请, 我提交的删除申请 } from "@/lib/enterprise/delete-request";
import { 删除申请开着 } from "@/lib/enterprise/delete-request-core";
import type { 组织 } from "@/lib/enterprise/org-core";
import type { 谁 } from "@/lib/enterprise/permissions";

type 看的人 = 谁 & { 视图由?: unknown };
const 时 = (d: Date) => beijingWallIso(d).slice(0, 16).replace("T", " ");
const 写时间 = <T extends { 提交时间: Date; 处理时间: Date | null }>(x: T) => ({ ...x, 提交时间: 时(x.提交时间), 处理时间: x.处理时间 && 时(x.处理时间) });

export async function 读处理页(me: 看的人, org: 组织 | null, 现在: Date) {
  if (!删除申请开着()) return null;
  const 待处理 = 处理页看谁的(me, org) ? await 待处理的删除申请(me, org, 现在) : null;
  const 我的 = await 我提交的删除申请(me);
  return { 待处理: 待处理?.map(写时间) ?? null, 我的: 我的.map(写时间), 能处理: !me.视图由 && 能处理删除申请(me, org), 能撤: !me.视图由 };
}

/** 首页待办给看得到处理页的人：系统管理员、只读的「管理员」（只能看） */
export async function 读删除待办(me: 看的人, org: 组织 | null, 现在: Date) {
  if (!删除申请开着() || me.视图由 || !处理页看谁的(me, org)) return [];
  return (await 读处理页(me, org, 现在))?.待处理 ?? [];
}

export type 处理页数据 = NonNullable<Awaited<ReturnType<typeof 读处理页>>>;
