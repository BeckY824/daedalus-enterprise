/**
 * 操作日志、必填拦截记录给谁看（客户 E-490 第 3 条、E-497 第 2 条，P-全局-03 / P-全局-12）：
 *   - 系统管理员（进得了设置的）：全部，照旧；导出记录、导出必填拦截只有他
 *   - 销售管理（业务角色 sales_mgr）：只看自己 + 下属做的，只看不导出
 *     下属 = 复盘 / 首页卡按人看的那一圈（board-member.ts 复盘负责人of → 组织范围of，不另写一套）
 *   - 别的人：看不到
 * 权限只认业务角色，账号 role 不看。
 */
import type { 组织 } from "./org-core";
import { 有业务角色 } from "./permissions";
import { 复盘负责人of } from "@/lib/project/board-member";

export type 日志范围 = { 全部: true } | { 全部: false; 人们: string[] } | null;

/** 纯函数（测试直接用）。可进 = 能进设置的系统管理员 */
export function 日志范围of(me: { id: string }, org: 组织 | null, 可进: boolean): 日志范围 {
  if (可进) return { 全部: true };
  if (!org || !有业务角色(me, org, "sales_mgr")) return null;
  // 复盘负责人of 回 null = 能看全部的人（这里不放开：销管兼了管理员也只看自己 + 下属之外不加），退回只看自己
  const 人们 = 复盘负责人of(org, me.id) ?? [me.id];
  return { 全部: false, 人们: [...new Set([me.id, ...人们])] };
}
