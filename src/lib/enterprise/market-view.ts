/**
 * 市场角色的项目页（11-04 P-界面-05 / 08、P-看-05 / 06、P-线索-02）。只认「市场成员」「市场管理」两类，别的角色一律 null、照旧。
 *
 * 范围（不另开视图，就是左栏「项目」页的默认范围）：
 * - 市场成员（含渠运）：自己负责的 ∪ 自己创建、已分配给别人的（不在公海）。
 * - 市场管理：本人 + 全部下级（实线逐级、虚线下属及混合链，E-1226 第二步）负责的或创建的（不在公海），多一个「创建人」筛选。
 *   团队范围（team-scope 看得到的项目）给市场管理的是全部市场成员（P-看-04 还没做），这里按下级收窄。
 * - 都加上自己是已加入组员的（组员本来就能进、能看，不收）。
 * - 进了公海的不在项目页（归因看渠道页看板的「进公海」）；被领走后 pooledAt 清空、负责人是领走的人，照这条又回来。
 *
 * 只看进度（P-看-06）：负责人不在圈里、我也不是组员 → 列表里看得到这一行，点不进详情；
 * 详情页、搜索、提醒链接、收藏、直接输网址都在服务端挡（见 市场挡详情）。
 * 例外：等「市场复核」、我能拍板的那条（复核要进详情看来龙去脉），照旧能进。
 */
import { 冷却起点 } from "@/lib/biz-core/pool-cooldown";
import { 停用建项目条件 } from "@/lib/offboard-creator";
import type { 组织 } from "@/lib/project-core/org-core";
import { 只看的人, 看得到的全部下级, 是市场角色, 能看全部, 只读角色 } from "@/lib/biz-core/permissions";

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

/**
 * 项目列表的 where（和别的条件 AND）。创建人 = 市场管理在筛的那位，不在圈里的当没筛。
 * 并入 = 圈里的人建的项目被合并走后、留下的那个项目编号（visibility.ts 并入留下项目，E-575 同类）：视同自己建的、已有负责人，
 * 同样不在公海（上面 pooledAt: null）；负责人不在圈里，所以只看进度、进不了详情（只看进度 / 市场挡详情照旧）
 */
export function 市场项目条件(我: string, 圈: readonly string[], 创建人 = "", 并入: readonly string[] = [], 含放回 = false, 停用建: readonly string[] = [], 冷却天数?: number | null) {
  const 筛 = 创建人 && 圈.includes(创建人) ? 创建人 : "";
  const 本 = 非公海市场项目条件(我, 圈, 筛, 并入, 停用建);
  // 含放回（E-857）：市场成员创建人自己放回公海的项目，只读可见、也要在项目列表里（创建人豁免下看得到的那一类）；按别人筛创建人时不并
  if (!含放回 || (筛 && 筛 !== 我)) return 本;
  return { OR: [本, 本人放回的公海项目(我, 冷却天数)] };
}

/** 我建的、我最近一次放回公海、现在还在公海的项目（市场成员创建人豁免，E-857） */
export const 本人放回的公海项目 = (我: string, 冷却天数: number | null | undefined) => ({ pooledAt: { gte: 冷却起点(undefined, 冷却天数) }, creatorId: 我, poolPrevOwnerId: 我 });

function 非公海市场项目条件(我: string, 圈: readonly string[], 筛: string, 并入: readonly string[], 停用建: readonly string[]) {
  return {
    pooledAt: null,
    ...(筛 ? { creatorId: 筛 } : {}),
    OR: [
      { ownerId: { in: [...圈] } },
      { creatorId: { in: [...圈] }, ownerId: { not: "" } },
      ...(并入.length ? [{ id: { in: [...并入] } }] : []),
      ...停用建项目条件(停用建),
      { members: { some: { userId: 我, inviteStatus: "JOINED" } } },
    ],
  };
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

/**
 * 按部门认的市场成员、没有市场角色（P-看-17，用户 11-24；X-165 11-25 扩到不论兼什么业务角色）：在市场成员名单里（M-角色-02 按部门认，或逐人设的），
 * 没有市场角色（市场管理、渠运），市场视角of 也不认他（兼着销售 / 销管 / 总管理 / 教练 / 只读管理员，或设了只看某人）。
 * 口径同列表放开的条件（visibility.ts 市场的人：名单里的给 [id]，P-看-05）：项目页按他业务角色那套画、列表不收窄，
 * 详情 能看项目 只认业务角色，自己建的、已分给别人的可能进不去（兼销管的按下属口径能进的照常进，调用方另判 能看项目）。
 * 设了「只看某人」的不算：列表走只看某人那条（visibility.ts），不按 市场的人 放开
 */
export function 部门市场无市场角色(org: 组织 | null, id: string, 市场成员集: ReadonlySet<string>): boolean {
  if (!org || 只看的人(org, id) || !市场成员集.has(id)) return false;
  // 系统管理员、只读管理员、教练详情本来都进得去，不会被挡；排除掉，免得手动带 hl 打开客户页落到市场那套项目页
  if (能看全部({ id }, org) || 只读角色({ id }, org)) return false;
  return !是市场角色(org, id) && 市场视角of(org, id, 市场成员集) === null;
}

/**
 * 这条是不是「部门市场无市场角色」的人点进来、该跳市场视角页（P-界面-11）而不是 404 的那种：自己建的、已分给别人（有负责人、不在公海）、自己也没进组。
 * 只认列表里真有这一行的（同 市场项目条件 的「建的人在圈里、已有负责人」），调用方另判 能看项目 不过才跳
 */
export function 部门市场无市场角色该转向(
  org: 组织 | null, 我: string, 市场成员集: ReadonlySet<string>,
  p: { id?: string; ownerId: string; creatorId?: string | null; pooledAt?: Date | null; 已加入?: readonly string[] },
  并入项目?: readonly string[],
): boolean {
  // 自己建的项目被合并走后留下的那个（E-575 followup）按自己建的算：id 在并入名单里
  const 算自己建的 = p.creatorId === 我 || (!!p.id && !!并入项目?.includes(p.id));
  if (p.pooledAt || !p.ownerId || p.ownerId === 我 || !算自己建的 || p.已加入?.includes(我)) return false;
  return 部门市场无市场角色(org, 我, 市场成员集);
}
