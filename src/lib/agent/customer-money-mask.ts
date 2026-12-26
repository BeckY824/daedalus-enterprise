/**
 * 客户级 AI 材料（智能总结、唤醒话术、转介绍邀约、首页问 X³ 读客户、战前速览按客户进入）和客户页已签约要不要抹钱数：
 * 直接问库「这位客户名下有没有对我遮金额的项目」，不限进行中、不限公海、没有个数上限；材料里带到的项目（沟通挂的、另传的）并上。有一个就整份抹。
 * 只多遮不多露。不是被遮身份直接回 false，不查项目。抹用 ai-card-money.ts 的 抹金额。
 */
import { prisma } from "@/lib/prisma";
import { 权限组织 } from "@/lib/enterprise/org";
import { 新增金额遮名单, 新增金额遮条件, 金额遮角色, 金额遮的项目ids } from "@/lib/project/amount-mask";
import { 分段查 } from "@/lib/sql-chunk";

export async function 客户材料金额遮(me: { id: string }, 客户id: string, 沟通ids: readonly string[], 另项目ids: readonly string[] = []): Promise<boolean> {
  if (!金额遮角色(await 权限组织(), me.id)) return false;
  const 挂着 = await 分段查([...沟通ids], (段) => prisma.followUpProject.findMany({ where: { followUpId: { in: 段 } }, select: { projectId: true } }));
  if ((await 金额遮的项目ids(me, [...挂着.map((x) => x.projectId), ...另项目ids])).size) return true;
  const 条 = 新增金额遮条件(await 新增金额遮名单(me));
  return !!条 && !!(await prisma.project.findFirst({ where: { AND: [{ customerId: 客户id }, 条] }, select: { id: true } }));
}
