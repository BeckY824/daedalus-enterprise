/**
 * 客户列表「仅项目」一小块的取数（从 customers/page.tsx 拆出来，页面文件行数守卫）：
 * 筛选只认白名单（仅项目安全条件：名字 / 简称 / 公司、客户类型；别的有值、按金额 / 级别 / 创建时间排 = 不摆）。不进 total、不进导出。
 * 「我待跟的」（scope=due）这一页只摆今天到期或过期的那几位，到期最久在前。
 * 调用前由页面判过：企业版项目模式、第 1 页、「客户」页签、不是子集、不是市场角色、列表视图
 */
import { 仅项目安全条件, 仅项目筛选口径 } from "@/lib/enterprise/project-only-customers";
import { 仅项目列表行们 } from "@/lib/enterprise/project-only-list-rows";
import { 仅项目待跟ids } from "@/lib/enterprise/customer-due-list";
import type { 组织规则 } from "@/lib/project-core/org-rules";

export async function 仅项目一小块(me: { id: string; role?: string | null }, sp: Record<string, string | undefined>, 规则P: Promise<组织规则> | null, 回收天内: boolean) {
  // 三态关着时地址栏带的 triState 列表当没筛（query.ts），这一块也当没筛；recycleWithin 同理（值有效且客户回收开着才算筛，1215A-16）
  const 三态关 = !(await 规则P)?.三态.开;
  const 认的 = Object.entries(sp).filter(([k]) => k in 仅项目筛选口径 && !(k === "triState" && 三态关) && !(k === "recycleWithin" && !回收天内));
  const 条件 = 仅项目安全条件({ ...Object.fromEntries(认的), sort: sp.sort });
  return 条件 ? 仅项目列表行们(me, 条件, sp.scope === "due" ? await 仅项目待跟ids(me) : undefined) : undefined;
}
