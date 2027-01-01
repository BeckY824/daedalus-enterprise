/** 是不是岗位账号（从 enterprise/finance-people 拆出：登录、飞书、接口令牌都要认，T-1798）。 */
import { 包没装 } from "@/lib/packs-off";
import { prisma } from "@/lib/prisma";
import { 财务板块开着, 财务板块库里开着 } from "@/lib/project-core/finance-board/switch";
import { 能力有效 } from "@/lib/capability";

/**
 * 这个账号是不是岗位账号（只能进发货待办）。不是企业版、没被标上的一律不是，不多读库。
 * 标上了、开关缓存却说关着：再直接读一次库（缓存最多旧 3 秒、进程刚起时是空的），那一刻不能把他当普通账号放进来
 */
export async function 是岗位账号(id: string): Promise<boolean> {
  // 财务包没装：能力键全关，但标过的人仍是岗位账号，不能因此当普通账号放进来（T-1704）；登录处会说清
  if (包没装("财务")) return !!(await (await import("@/lib/biz-core/org")).读组织())?.岗位账号?.has(id);
  // 授权层不放（含不是企业版）就不用往下读库：下面两处开着的判断必然都是否
  if (!能力有效("finance-board", true)) return false;
  const { 读组织 } = await import("@/lib/biz-core/org");
  return !!(await 读组织()).岗位账号?.has(id) && (财务板块开着() || (await 财务板块库里开着(prisma)));
}
