/**
 * 话术库「谁能进」（E-1238 回 二.1、E-1241 回 四）：开关打开后，只有名单里的角色能看到入口、页面和接口。
 * 默认 = 总管理（含条线总管理、系统管理员）+ 销售管理；名单存在设置里，系统管理员能加角色（她说一周后扩到销售）。
 * 系统管理员不受名单限制（永远能进，免得名单误清空把自己锁在外面）。只靠设置值，不看日期。
 * 录音加精的提名不走这里（任何人看得到那条录音就能提名，见 recording-star.ts），所以没有话术库权限的销售提名照走。
 */
import { getSetting, setSetting } from "@/lib/settings";
import { 有业务角色, 是系统管理员, type 谁 } from "@/lib/enterprise/permissions";
import type { 组织 } from "@/lib/enterprise/org-core";
import type { 业务角色 } from "@/lib/sync/dept-policy";

export const 话术库角色key = "enterprise.script_library.roles";
export const 话术库默认角色: readonly 业务角色[] = ["director", "sales_mgr"];
/** 能加进名单的角色（只读管理员、销售教练进了也写不了，但能看；都列出来由系统管理员定） */
export const 话术库可选角色: readonly 业务角色[] = ["director", "sales_mgr", "sales", "coach", "admin", "marketing_mgr", "channel_ops", "project_ops"];

export async function 读话术库角色(): Promise<readonly 业务角色[]> {
  const v = await getSetting<unknown>(话术库角色key);
  if (!Array.isArray(v)) return 话术库默认角色;
  return 话术库可选角色.filter((r) => v.includes(r));
}

export async function 存话术库角色(们: readonly string[]): Promise<readonly 业务角色[]> {
  const 好 = 话术库可选角色.filter((r) => 们.includes(r));
  await setSetting(话术库角色key, 好);
  return 好;
}

/** 纯函数：这个人在名单里吗（系统管理员永远在） */
export function 在话术库名单(me: 谁, org: 组织 | null, 名单: readonly 业务角色[] = 话术库默认角色): boolean {
  if (!org) return false;
  return 是系统管理员(me, org) || 有业务角色(me, org, ...名单);
}

/** 入口、页面、每个动作共用的那一道门（读设置里的名单） */
export async function 能进话术库(me: 谁, org: 组织 | null): Promise<boolean> {
  if (!org) return false;
  return 在话术库名单(me, org, await 读话术库角色());
}
