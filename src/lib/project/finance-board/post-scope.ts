/** 数据范围层（lib/enterprise/visibility.ts）用的两种「几乎什么都看不到」和认岗位账号（T-1056） */
import type { 限定 } from "@/lib/team-scope";
import type { 组织 } from "@/lib/enterprise/org-core";
import { 填指定人 } from "@/lib/enterprise/finance-people-fill";
import { 财务板块库里开着 } from "./switch";

export { 指定人键 } from "@/lib/enterprise/finance-people-core";

/** 没认出人：只看公海（谁的 id 都不会是这个） */
export const 只看公海: 限定 = { 我: ["__无"], 互看: false, 别人的: new Set() };
/** 岗位账号（T-1056）：第二道拦。客户、项目、公海、沟通、线索一条不给，写也拒；第一道在 lib/auth.ts，漏了哪个入口这里还是空 */
export const 岗位账号空: 限定 = { ...只看公海, 全空: true, 只读: "这个账号只能办发货待办" };

/** 先把指定人名单填进组织，再判这个人是不是岗位账号（开关直接读库现判） */
export async function 认岗位账号(org: 组织, id: string, db: Parameters<typeof 财务板块库里开着>[0], 名单原文: string | undefined): Promise<boolean> {
  填指定人(org, 名单原文);
  return !!org.岗位账号?.has(id) && (await 财务板块库里开着(db));
}
