/**
 * 「这个人在冷项目页看不看得到」：列表（cold-choice-list.ts）和催办通知（cold-project-remind.ts）共用，不各写一份（T-1752）。
 * 定时任务里没有登录会话：给收件人算时包在 以谁的身份(收件人, …) 里。
 */
import { prisma } from "@/lib/prisma";
import { 首页卡的人 } from "@/lib/biz-core/home-card-people";
import { 露客户条件 } from "@/lib/project-core/list";
import { 分段查 } from "@/lib/sql-chunk";
import type { 组织 } from "@/lib/biz-core/org";
import { 条线范围of } from "@/lib/biz-core/line-viewer";

/** 冷项目页按负责人筛的那一圈：首页卡的人；不带这一圈的总管理再看条线范围；undefined = 全看 */
export async function 冷项目圈(me: { id: string; role: string }, org: 组织): Promise<readonly string[] | undefined> {
  return (await 首页卡的人(me)) ?? 条线范围of(org, me.id)?.人们;
}

/** 这些项目里露客户名给我的是哪几个 */
export async function 露的项目们(me: { id: string }, ids: string[]): Promise<Set<string>> {
  const 露 = await 露客户条件(me);
  if (!露) return new Set(ids);
  return new Set((await 分段查(ids, (段) => prisma.project.findMany({ where: { id: { in: 段 }, ...露 }, select: { id: true } }))).map((r) => r.id));
}
