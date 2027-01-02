/**
 * 首页聊天记沟通（T-1899）：客户有几个能记的在推项目、话里没点到项目名时，模型自己填的项目不用，让人在卡上选。
 * 只认这一句里说出的项目全名；说简称、上一句说过的都让人选：猜简称和前后句审了四轮，每轮都有漏的叫法，会把别家的项目带过来
 */
import { prisma } from "@/lib/prisma";
import { 可记沟通项目们 } from "@/lib/biz-core/follow-needs-project";
import { 本轮点名 } from "./project-named";
import type { ToolContext } from "./tool-context";

export async function 去掉没点名的项目<T extends Record<string, unknown>>(a: T, ctx: ToolContext, customerId: string): Promise<T> {
  // 只管首页：带着页面问的（悬浮面板）和飞书代人跑的不动
  if (!ctx.网页 || ctx.带页面 || ctx.b.projectMode !== true || !a.projectId || !customerId) return a;
  const me = await prisma.user.findUnique({ where: { id: ctx.userId }, select: { id: true, role: true } });
  if (!me) return a;
  const 们 = (await 可记沟通项目们(me, customerId)).可记;
  const p = 们.find((x) => x.id === a.projectId);
  if (!p || 们.length < 2) return a;
  const customer = await prisma.customer.findUnique({ where: { id: customerId }, select: { name: true, shortName: true } });
  return customer && 本轮点名({ ...p, customer }, 们, ctx.问题) ? a : { ...a, projectId: undefined };
}
