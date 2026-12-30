/**
 * 打法谁能写、谁能审（T-0670）。能力开关 playbook 默认关。「谁都不能审自己写的」在 playbook-db.ts 里判。
 */
import { 新功能开着, 能力表 } from "@/lib/capability";
import { 是系统管理员, 有业务角色, type 谁 } from "@/lib/enterprise/permissions";
import { 权限组织 } from "@/lib/enterprise/org";
import { getSetting } from "@/lib/settings";
import { 包库带原始 } from "@/lib/pack-db";

export const 把关人键 = "enterprise.playbook.reviewers";
/** 销售跟哪位教练：存在本人的 UserPref（只读身份也写得进） */
export const 跟谁键 = "playbook-coach";

export const 打法开着 = (): boolean => 新功能开着(能力表.打法);

export async function 能写教练打法(人: 谁): Promise<boolean> {
  return 有业务角色(人, await 权限组织(), "coach");
}
export async function 能写行业打法(人: 谁): Promise<boolean> {
  return 是系统管理员(人, await 权限组织());
}
export async function 能审打法(人: 谁): Promise<boolean> {
  if (await 能写行业打法(人)) return true;
  const 名单 = await getSetting<unknown>(把关人键);
  if (!Array.isArray(名单) || !名单.includes(人.id)) return false;
  return !!(await 包库带原始("教练").user.findFirst({ where: { id: 人.id, active: true }, select: { id: true } }));
}

/** 话术库页的「打法」页签给谁：开关开着，且能进话术库、是销售教练或能审打法 */
export async function 能看打法页(人: 谁, 进库: boolean): Promise<boolean> {
  return 打法开着() && (进库 || (await 能写教练打法(人)) || (await 能审打法(人)));
}
/** 本人跟的那位教练；空串 = 只用行业打法 */
export async function 读我跟的教练(userId: string): Promise<string> {
  return (await 包库带原始("教练").userPref.findUnique({ where: { userId_key: { userId, key: 跟谁键 } } }))?.value ?? "";
}
