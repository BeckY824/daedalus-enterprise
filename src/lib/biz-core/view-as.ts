/**
 * 切换视图：要认组织身份的两个判断。验票、写拦、留痕在根上 lib/view-as-core.ts（大门的数据范围层要用，下层不引上层），这里照旧全部转出
 */
// 不引 finance-board/switch：它带进 capability，team-scope 经这里引到，测试里换库的 mock 会失效（写开关落到默认库）
import { 包没装 } from "@/lib/packs-off";
import { 新功能开着 } from "@/lib/new-feature-gate";
import { 能力表 } from "@/lib/capability-data";
import { 是系统管理员of, type 组织 } from "@/lib/project-core/org-core";

export * from "@/lib/view-as-core";

/**
 * 能不能切换视图：只给系统管理员（V3.5.1，11-03）= 业务角色总管理（director），没设业务线或带系统管理员标记（P-判定-06，同 permissions.ts 是系统管理员）。
 * 条线总管理、管理员只读、账号 ADMIN 都不行。菜单（view-as-menu.ts）、action（view-as-actions.ts）、认票（auth.ts）同这一处
 */
export function 能切换视图(org: 组织, userId: string): boolean {
  return 是系统管理员of(org, userId);
}

/** 能不能被看：不能是系统管理员（管理员之间互看待定，先不给）。名单、开始视图、认票同这一处 */
export function 能被看(org: 组织, userId: string): boolean {
  // 岗位账号（T-1056）只有发货待办一页，不给以他的视图查看
  return !是系统管理员of(org, userId) && !((包没装("财务") || (新功能开着(能力表.财务管理) && 新功能开着(能力表.财务板块))) && org.岗位账号?.has(userId));
}
