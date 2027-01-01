/** 从 lib/project/list 拆出来、企业版也要用的那几个：只靠底层，说明见原文件 */
import { defaultClient } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { 客户读条件 } from "@/lib/team-scope";
import { 项目不在公海 } from "@/lib/project-core/pool-cond";

/**
 * 「露客户」（db.ts 露客户）的库里写法：客户在我读客户的范围里，或项目不在公海、负责人是我。不限定（全看得到）= null。
 * 项目列表按客户名搜、按号码筛、按客户来源算渠道时，客户不露的不算中（不然拿名字 / 号码 / 渠道试得出同事客户挂着哪些项目）；
 * 原来取回 500 条后在内存里滤，11-11 挪进 where，count 和分页才对得上
 */
export export async function 露客户条件(me: { id: string }): Promise<Prisma.ProjectWhereInput | null> {
  const 范围 = await 客户读条件(defaultClient);
  return 范围 ? { OR: [{ customer: 范围 as Prisma.CustomerWhereInput }, { ...项目不在公海, ownerId: me.id }] } : null;
}
