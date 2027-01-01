/** 数据范围层（lib/enterprise/visibility.ts）用的两种「几乎什么都看不到」和认岗位账号（T-1056） */

import type { 组织 } from "@/lib/project-core/org-core";
import { 填指定人 } from "@/lib/enterprise/finance-people-fill";
import { 财务板块库里开着 } from "@/lib/project-core/finance-board/switch";

export { 指定人键 } from "@/lib/enterprise/finance-people-core";

/** 先把指定人名单填进组织，再判这个人是不是岗位账号（开关直接读库现判） */
export async function 认岗位账号(org: 组织, id: string, db: Parameters<typeof 财务板块库里开着>[0], 名单原文: string | undefined): Promise<boolean> {
  填指定人(org, 名单原文);
  return !!org.岗位账号?.has(id) && (await 财务板块库里开着(db));
}
