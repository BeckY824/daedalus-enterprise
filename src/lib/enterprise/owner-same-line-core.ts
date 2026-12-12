/**
 * 不允许跨业务线当负责人（E-1245-回 01 选 A，12-12；取代 P-转-08「接手人不限业务线」）的纯判定。
 * 转让、分配、离职交接、改负责人时，接手人只能是和客户 / 项目同一条业务线的人；要跨线合作就邀请做组员（邀请不拦）。
 *
 * - 对象线：客户 / 项目自己的标签（内贸 / 外贸）；标签空按现行取法（line-viewer.ts 客户属线条件 / 项目属线条件）：
 *   负责人在外贸成员里 = 外贸，否则内贸；公海里的（负责人是占位）按放进公海的历史负责人判，从没进过公海又没标签 = 说不清（放行）。
 *   标「暂不分配」= 不拦。
 * - 接手人没设业务线：按「不是同一条线」拒，提示先给他设业务线。系统管理员操作也不例外。
 * - 只拦「新写入」：对象已归接手人的不算换；存量跨线的负责人照常能看、能改资料，保存没改负责人的表单不拦。
 * 不碰数据库；查库那层在 owner-same-line.ts。
 */
import { 是系统管理员of, type 组织 } from "./org-core";
import { 是业务线 } from "./assign-line";
import type { 业务角色 } from "@/lib/sync/dept-policy";

export type 线名 = "内贸" | "外贸";

/** 接手人的业务线：组织成员上的线，没设（或存坏了）= null */
export function 接手人的线(org: 组织, userId: string): 线名 | null {
  const l = org.成员.get(userId)?.line;
  return 是业务线(l) ? l : null;
}

/** 一位客户 / 项目的业务线所需的行：标签、负责人、是不是在公海里、放进公海前的负责人们 */
export type 线行 = { bizLine?: string | null; ownerId: string | null; 在公海?: boolean; 公海前负责人们?: readonly (string | null)[] };

/** 对象是哪条线；null = 不拦（暂不分配、说不清） */
export function 对象的线(行: 线行, org: 组织): 线名 | null {
  if (行.bizLine === "内贸" || 行.bizLine === "外贸") return 行.bizLine;
  if (行.bizLine === "暂不分配") return null;
  // 标签空：公海里的按放进公海的历史负责人；有历史、其中有外贸的算外贸，有历史但没外贸算内贸；没历史说不清
  const 历史 = (行.公海前负责人们 ?? []).filter((x): x is string => !!x);
  if (行.在公海 || !行.ownerId || !org.成员.has(行.ownerId)) {
    if (!(行.公海前负责人们 ?? []).length) return null;
    return 历史.some((id) => org.成员.get(id)?.line === "外贸") ? "外贸" : "内贸";
  }
  return org.成员.get(行.ownerId)?.line === "外贸" ? "外贸" : "内贸";
}

export const 跨线提示尾 = "要和别线的同事合作，请邀请他做组员";

/** 这位接手人能不能接这条线的对象；能 = null。对象线 null 不拦 */
export function 同线话(对象线: 线名 | null, 接手人线: 线名 | null, 对象: "客户" | "项目"): string | null {
  if (!对象线) return null;
  if (接手人线 === 对象线) return null;
  if (!接手人线) return `接手人还没设业务线，先给他设好业务线再转（${对象}是${对象线}线，负责人只能是同一条业务线的人）`;
  return `这${对象 === "客户" ? "位客户" : "个项目"}是${对象线}线，接手人是${接手人线}线：负责人只能是同一条业务线的人；${跨线提示尾}。如果是${对象}的业务线标错了，先改${对象}的业务线（客户和项目的业务线要分别改，改客户不会连带改项目）`;
}

/** 候选名单只留同线的人（对象线 null 不筛）；全空时给一句说明 */
export function 只留同线<T extends { id: string }>(人们: readonly T[], org: 组织, 对象线: 线名 | null): T[] {
  return 对象线 ? 人们.filter((u) => 接手人的线(org, u.id) === 对象线) : [...人们];
}
/** 候选筛完没人时下拉里写的原因（1212A-70c） */
export const 没同线可选话 = (线: 线名) => `没有${线}线的可选同事`;
/** 批量里两条线都有：不悄悄漏掉，要求分开转 */
export const 分开转话 = (内: number, 外: number) => `选中的里有内贸 ${内} 个、外贸 ${外} 个，负责人只能是同一条业务线的人，请分开转（每次只选同一条线的）`;
export const 无同线候选话 = (线: 线名) => `没有${线}线的人可以接，请先给同事设好业务线，或把对象的业务线改正`;

/* ───────────── 创建人也不跨线（E-1246-回，12-12）：别线的客户 / 项目不能新建、不能改过去 ───────────── */

/**
 * 受这条规矩管的角色（E-1247 已定 B：市场管理、渠道运营也管；豁免名单就是「不在这里的」，只改这一处）：
 * 设了业务线的销售、销售管理、市场管理、渠道运营，和条线总管理（总管理设了业务线、又不是系统管理员）。
 * 不管：系统管理员（没设线的总管理，或带系统管理员标记的）、没设业务线的人（没有「自己的线」可比，现状不变）。
 */
export const 按线管新建的角色: readonly 业务角色[] = ["sales", "sales_mgr", "marketing_mgr", "channel_ops"];

/** 这个人要不要受「不能新建 / 改成别线」管：要 = 他自己的线，不要 = null */
export function 受线管的线(org: 组织, userId: string): 线名 | null {
  const m = org.成员.get(userId);
  if (!m || !是业务线(m.line)) return null;
  const 兼销售 = m.角色们.some((r) => 按线管新建的角色.includes(r));
  const 条线总管理 = m.角色们.includes("director") && !是系统管理员of(org, userId);
  return 兼销售 || 条线总管理 ? m.line : null;
}

/** 新建别线的客户 / 项目被拦的话（对象线是「暂不分配」/ 空 = 不拦） */
export function 新建别线话(自己线: 线名 | null, 对象线: string | null | undefined, 对象: "客户" | "项目"): string | null {
  if (!自己线 || !是业务线(对象线) || 对象线 === 自己线) return null;
  return `你是${自己线}，不能新建${对象线}${对象}。请让${对象线}的同事建好后，邀请你加入项目组`;
}

/** 把自己名下的客户 / 项目业务线改成别线被拦的话：旧线没变、改成自己的线、改成暂不分配都不拦；从暂不分配 / 空改过去也拦 */
export function 改成别线话(自己线: 线名 | null, 旧线: string | null | undefined, 新线: string | null | undefined, 对象: "客户" | "项目"): string | null {
  if (!自己线 || !是业务线(新线) || 新线 === 自己线 || 新线 === 旧线) return null;
  return `你是${自己线}，不能把${对象}改成${新线}。请找系统管理员改`;
}
