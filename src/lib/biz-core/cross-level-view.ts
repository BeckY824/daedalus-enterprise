/**
 * 隔级只看（E-1292 / E-1293）：市场管理（含兼销售管理等）看得到非直属（隔级、虚线）下属建的项目，但只能看项目本身：
 * 沟通正文、沟通附件、项目附件、复盘卡材料不给，不能改、不能转让。
 * 「遮与不遮」只在这一处判：只因「非直属下级建的」这一条路径才看得到才遮；
 * 直属下级建的照旧；本人负责、销管下属、参与人、条线、公海等别的路径看得到的不误遮（判法 = 全路径看得到、去掉隔级这条后看不到）。
 * 纯市场管理（市场视角）原本就按「负责人在不在圈里」挡，不走这里（market-view-db 被遮项目们 只给兼角色用）。
 */
import { 能看项目原路径, 有, 老, type 谁, type 权限项目 } from "@/lib/biz-core/permissions";
import type { 组织 } from "@/lib/project-core/org-core";

export function 隔级才看得到(me: 谁, p: 权限项目, org: 组织 | null): boolean {
  if (老() || !org || p.pooledAt || !p.creatorId || p.creatorId === me.id) return false;
  if (!有(org, me.id, ["marketing_mgr"])) return false;
  return 能看项目原路径(me, p, org) && !能看项目原路径(me, p, org, true);
}
