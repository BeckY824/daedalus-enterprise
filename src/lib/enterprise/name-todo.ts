/** 首页「名称待补」提醒（T-1457）：本人名下、不在公海、名字以「名称待补」开头的客户数。现查现算，不建待办行 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 待补名 } from "./customer-name-rule";

/** 首页的数和点开的列表同一份条件：项目全都已结束（都有结局）的不挂，还没有项目的照挂；回收站里的项目不算数 */
export const 待补名条件: Prisma.CustomerWhereInput = {
  name: { startsWith: 待补名 },
  OR: [{ projects: { none: { deletedAt: null } } }, { projects: { some: { deletedAt: null, result: null } } }],
};

export const 数待补名 = (userId: string): Promise<number> =>
  prisma.customer.count({ where: { salesOwnerId: userId, pool: { is: null }, ...待补名条件 } });

/** 点开去的客户列表：「我负责的」里只看占位名（客户页认 namePending，customers/query.ts） */
export const 待补名列表 = "/customers?scope=mine&namePending=1";
