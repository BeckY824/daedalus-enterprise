/** 市场视角的认人、圈、挡详情（纯判断） */
import type { 组织 } from "@/lib/project-core/org-core";
import { 只看的人, 看得到的全部下级 } from "@/lib/biz-core/permissions";

export type 市场视角 = "市场成员" | "市场管理";

/**
 * 一个人在项目页算不算市场视角。总管理 / 销售 / 销管兼着的不算（他们本来的范围更大）；设了「只看某人」的照旧走那条。
 * 销售教练、只读管理员（看全部那一类）放在市场部门里也不算（录音点评跟进 11-22，3703 实操：教练在市场部门里按「市场成员」挡详情，
 * 打开哪个项目都是「没有找到这条记录」）：他们按 P-教练-01 / 只读管理员的口径看全部，不论部门
 */
export function 市场视角of(org: 组织 | null, id: string, 市场成员集: ReadonlySet<string>): 市场视角 | null {
  if (!org || 只看的人(org, id)) return null;
  const 们 = org.成员.get(id)?.角色们 ?? [];
  if (们.some((r) => r === "director" || r === "sales" || r === "sales_mgr" || r === "coach" || r === "admin")) return null;
  if (们.includes("marketing_mgr")) return "市场管理";
  if (市场成员集.has(id) || 们.includes("channel_ops")) return "市场成员";
  return null;
}

/** 圈：市场成员 = 自己；市场管理 = 自己 + 全部下级（实线逐级照 业务线放行 + 经虚线不按线滤，E-1226 第二步；同 看得到下属的） */
export function 市场圈(org: 组织, id: string, 视角: 市场视角): string[] {
  if (视角 === "市场成员") return [id];
  return [id, ...看得到的全部下级(org, id)];
}

/** 这一行是不是「只看进度」：负责人不在圈里、我不是已加入的组员、也不是等我拍板的市场复核 */
export function 只看进度(圈: readonly string[], 我: string, p: { ownerId: string; 已加入?: readonly string[] }, 等我复核 = false): boolean {
  if (等我复核) return false;
  if (圈.includes(p.ownerId)) return false;
  if (p.已加入?.includes(我)) return false;
  return true;
}

/**
 * 详情页、搜索、提醒、收藏那几处问：市场视角的人能不能进这条的详情。不是市场视角 = 不管（返回 false，交回原来的 能看项目）。
 * 进了公海的不在这里挡（公海页、领取那条照旧）
 */
export function 市场挡详情(
  org: 组织 | null, 我: string, 市场成员集: ReadonlySet<string>,
  p: { ownerId: string; pooledAt?: Date | null; 已加入?: readonly string[] }, 等我复核 = false,
): boolean {
  const 视角 = 市场视角of(org, 我, 市场成员集);
  if (!视角 || !org || p.pooledAt) return false;
  return 只看进度(市场圈(org, 我, 视角), 我, p, 等我复核);
}
