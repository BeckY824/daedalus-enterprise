/**
 * 操作日志、必填拦截记录给谁看（客户 E-490 第 3 条、E-497 第 2 条，P-全局-03 / P-全局-12）：
 *   - 系统管理员（进得了设置的）：全部，照旧；导出记录、导出必填拦截只有他
 *   - 销售管理（业务角色 sales_mgr）：只看自己 + 下属做的，只看不导出
 *     下属 = 复盘 / 首页卡按人看的那一圈（board-member.ts 复盘负责人of → 组织范围of，不另写一套）
 *   - 别的人：看不到
 * 权限只认业务角色，账号 role 不看。
 */
import { 全部下级, type 组织 } from "@/lib/project-core/org-core";
import { 写集合of } from "@/lib/biz-core/offboard-scope";
import { 有业务角色 } from "@/lib/biz-core/permissions";
import { 复盘负责人of } from "@/lib/biz-core/board-member";

export type 日志范围 = { 全部: true } | { 全部: false; 人们: string[] } | null;

function 下属们(org: 组织, 我: string): string[] {
  // 实线按业务线滤，和不兼教练的销售管理看到的一样
  const 实线 = 写集合of(org, 我), { 经虚线 } = 全部下级(org, 我);
  const 停用 = [...(org.离职上级 ?? [])].flatMap(([谁, 上]) => (实线.has(上) ? [谁] : []));
  return [...实线, ...经虚线, ...停用];
}

/** 纯函数（测试直接用）。可进 = 能进设置的系统管理员 */
export function 日志范围of(me: { id: string }, org: 组织 | null, 可进: boolean): 日志范围 {
  if (可进) return { 全部: true };
  if (!org || !有业务角色(me, org, "sales_mgr")) return null;
  // 复盘负责人of 回 null = 还兼着看得到全部的角色（教练、管理员）：日志不跟着放开，也不能缩成只剩自己，仍是自己 + 下属（含停用的下属）
  const 人们 = 复盘负责人of(org, me.id) ?? 下属们(org, me.id);
  return { 全部: false, 人们: [...new Set([me.id, ...人们])] };
}
