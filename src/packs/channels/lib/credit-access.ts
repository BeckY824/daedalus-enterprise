/**
 * 撞单归属名单谁能看（T-1629 癸）：市场这一侧（业务角色 市场管理、渠道运营）和能看全公司的人；页面按钮和服务端动作共用。
 */
import { 有规矩 } from "@/lib/house-rules";
import { 包没装 } from "@/lib/packs-off";
import { 权限组织 } from "@/lib/biz-core/org";
import { 只看的人, 只读角色, 有业务角色, 是市场角色, 能看全部 } from "@/lib/biz-core/permissions";
import { 是系统管理员of } from "@/lib/project-core/org-core";

export async function 能看归属名单(me: Parameters<typeof 能看全部>[0]): Promise<boolean> {
  if (!开着()) return false;
  const org = await 权限组织();
  if (只看的人(org, me.id)) return false; // 设了「只看某人」的不给看名单
  return 能看全部(me, org) || (!!org && 是市场角色(org, me.id));
}

const 开着 = () => !包没装("渠道") && 有规矩("渠道");

/** 协助奖算不算谁能定：市场管理、系统管理员（只读、只看某人的不行） */
export async function 能定协助奖(me: { id: string; role: string }): Promise<boolean> {
  if (!开着()) return false;
  const org = await 权限组织();
  if (!org || 只看的人(org, me.id) || 只读角色(me, org)) return false;
  return 有业务角色(me, org, "marketing_mgr") || 是系统管理员of(org, me.id);
}
