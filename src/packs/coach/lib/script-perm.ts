/**
 * 话术库（6.3 组织内教练·话术库，12-11）的权限，全部口径集中在这一个文件。纯函数，不碰库、不读开关。
 *
 * 口径来源：6.3 方案草稿 §3 / §4 的推荐值。**尚未经 Even 定的几处都在 话术口径 里**，Even 回话后只改这一处：
 *   - 看：所有登录成员都能看（含新人、销售教练、管理员、市场管理；草稿 Q8「全员能看全部」的推荐，待定）
 *   - 写话术：销售只能新建、并改 / 删自己手写的；销售管理、总管理（含条线总管理）、系统管理员能改 / 删全部（草稿 §3）
 *   - 场景增改：销售管理及以上（总管理、系统管理员）（Even E-1203 第四条定了方案 A；销售可在已有场景下写话术，不能增改场景）
 *   - 越线：改 / 删 / 改业务线都先判看得见，看不见的线一律拒
 *   - 只读角色（销售教练、只读管理员）一律不能写；兼了销售 / 销售管理的按所兼角色算（P-判定-01 并集）
 */
import { 有业务角色, 是系统管理员, 只读角色, type 谁 } from "@/lib/enterprise/permissions";
import type { 组织 } from "@/lib/enterprise/org-core";
import type { 业务角色 } from "@/lib/sync/dept-policy";
import { 两条线, 本人事业部, 线部门们, type 线部门 } from "@/lib/enterprise/assign-line";
import type { 线 } from "@/lib/enterprise/lead-assign";
import { 在话术库名单 } from "@/packs/coach/lib/script-roles";

/** 口径集中处：Even 定了谁能增改场景 / 谁能写话术，只改这里 */
export const 话术口径: {
  /** 能新建话术的业务角色（销售写自己的，不含只读） */
  写话术角色: readonly 业务角色[];
  /** 能改 / 删别人手写话术的业务角色 */
  管全部话术角色: readonly 业务角色[];
  /** 能增改场景：true = 仅系统管理员；改成 false 时看 管场景角色 */
  场景仅系统管理员: boolean;
  管场景角色: readonly 业务角色[];
} = {
  写话术角色: ["sales", "sales_mgr", "director"],
  管全部话术角色: ["sales_mgr", "director"],
  场景仅系统管理员: false,
  管场景角色: ["sales_mgr", "director"],
};

/**
 * 一条话术谁能看（Even E-1207，12-11）：话术的业务线固定三类 内贸 / 外贸 / 通用。
 *   - 系统管理员、销售教练：看全部
 *   - 其余人看 通用 + 自己所在的线（可看的线 一处算）：成员业务线有值 = 本线（含条线总管理）；
 *     没设线但部门落在内贸、外贸两条线的参与部门里 = 两条线都看；只落一条 / 按部门名判出一条 = 那条线；都判不出 = 只看通用
 *   - 线部门设置（设）由调用方读好传入；不传 = 当没设，部门只按部门名判
 * 所有话术列表、改 / 删、改业务线的新值都走这个函数；改规则只改这里。
 */
export function 可看的线(me: 谁, org: 组织 | null, 设: 线部门 | null = null): 线[] {
  const m = org?.成员.get(me.id);
  if (!org || !m) return [];
  if (m.line === "内贸" || m.line === "外贸") return [m.line];
  if (m.deptId && 设) {
    const 在 = 两条线.filter((l) => 设[l].length && 线部门们(org.部门, 设[l]).has(m.deptId!));
    if (在.length === 2) return [...在];
  }
  const 一 = 本人事业部(org, 设, me.id);
  return 一 ? [一] : [];
}

export function 能看这条话术(me: 谁, org: 组织 | null, 条: { bizLine: string | null }, 设: 线部门 | null = null): boolean {
  if (!org) return false;
  if (是系统管理员(me, org) || 有业务角色(me, org, "coach")) return true;
  const 它 = 条.bizLine ?? "通用";
  return 它 === "通用" || (可看的线(me, org, 设) as string[]).includes(它);
}

/** 我的业务线（内贸 / 外贸）；没设 = null。新建话术时当默认值，null 时必须手选 */
export function 我的业务线(me: 谁, org: 组织 | null): "内贸" | "外贸" | null {
  return org?.成员.get(me.id)?.line ?? null;
}

/** 新建话术、改业务线的新值能选的业务线（没动业务线不判）：销售只有本线和通用（兼了教练看得到别的线也一样）；系统管理员、销售管理、总管理照旧全列 */
export function 新建可选业务线(me: 谁, org: 组织 | null, 设: 线部门 | null = null): string[] {
  const 全 = 是系统管理员(me, org) || 有业务角色(me, org, ...话术口径.管全部话术角色);
  return [...(全 ? 两条线 : 可看的线(me, org, 设)), "通用"];
}

/** 看话术库：在名单角色里的成员（默认总管理、销售管理；设置里可加，见 script-roles.ts）；页面入口另看功能开关 */
export function 能看话术库(me: 谁, org: 组织 | null, 名单?: readonly 业务角色[]): boolean {
  return 在话术库名单(me, org, 名单);
}

/** 能新建话术：有写话术角色（或系统管理员）、不是只读角色 */
export function 能写话术(me: 谁, org: 组织 | null): boolean {
  if (!org || 只读角色(me, org)) return false;
  return 是系统管理员(me, org) || 有业务角色(me, org, ...话术口径.写话术角色);
}

/** 能改 / 删这一条：先要看得见这条；能写话术，且（条目是自己建的，或有管全部话术的角色 / 系统管理员） */
export function 能改话术(me: 谁, org: 组织 | null, 条: { createdById: string; bizLine?: string | null }, 设: 线部门 | null = null): boolean {
  if (!能写话术(me, org) || !org) return false;
  if (!能看这条话术(me, org, { bizLine: 条.bizLine ?? null }, 设)) return false;
  return 条.createdById === me.id || 是系统管理员(me, org) || 有业务角色(me, org, ...话术口径.管全部话术角色);
}

/** 能增改场景字典（新增、改名、停用）：销售管理及以上，只读角色不行 */
export function 能管场景(me: 谁, org: 组织 | null): boolean {
  if (!org || 只读角色(me, org)) return false;
  if (是系统管理员(me, org)) return true;
  return !话术口径.场景仅系统管理员 && 有业务角色(me, org, ...话术口径.管场景角色);
}
