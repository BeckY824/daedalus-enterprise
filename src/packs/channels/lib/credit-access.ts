/**
 * 撞单归属名单谁能看（T-1629 癸）：市场这一侧（业务角色 市场管理、渠道运营）和能看全公司的人；页面按钮和服务端动作共用。
 */
import { 有规矩 } from "@/lib/house-rules";
import { 包没装 } from "@/lib/packs-off";
import { 权限组织 } from "@/lib/enterprise/org";
import { 只看的人, 是市场角色, 能看全部 } from "@/lib/enterprise/permissions";

export async function 能看归属名单(me: Parameters<typeof 能看全部>[0]): Promise<boolean> {
  if (包没装("渠道") || !有规矩("渠道")) return false;
  const org = await 权限组织();
  if (只看的人(org, me.id)) return false; // 设了「只看某人」的不给看名单
  return 能看全部(me, org) || (!!org && 是市场角色(org, me.id));
}
