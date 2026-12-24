import { 财务板块写 } from "@/lib/team-scope";
import { 能办 } from "@/lib/enterprise/finance-people";
import type { 指定人岗位 } from "@/lib/enterprise/finance-people-core";
import type { 谁 } from "@/lib/enterprise/permissions";
import type { 组织 } from "@/lib/enterprise/org-core";

export const 不能办话 = "你不在这份名单里，办不了这一步";

/**
 * 财务、生产、发运写财务板块的新表都从这里走：先判身份，再放开只读拦（只放那 12 张新表）。
 * 负责人（销售）写自己的单不用包，走平时的写权限；回款、发票、合同、附件照旧走 凭证写 / 合同写。
 */
export async function 按身份写<T>(岗位: 指定人岗位, me: 谁, org: 组织 | null, fn: () => Promise<T>): Promise<T> {
  if (!能办(岗位, me, org)) throw new Error(不能办话);
  return 财务板块写(fn);
}
