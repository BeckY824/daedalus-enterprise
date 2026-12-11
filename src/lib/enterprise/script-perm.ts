/**
 * 话术库（6.3 组织内教练·话术库，12-11）的权限，全部口径集中在这一个文件。纯函数，不碰库、不读开关。
 *
 * 口径来源：6.3 方案草稿 §3 / §4 的推荐值。**尚未经 Even 定的几处都在 话术口径 里**，Even 回话后只改这一处：
 *   - 看：所有登录成员都能看（含新人、销售教练、管理员、市场管理；草稿 Q8「全员能看全部」的推荐，待定）
 *   - 写话术：销售只能新建、并改 / 删自己手写的；销售管理、总管理（含条线总管理）、系统管理员能改 / 删全部（草稿 §3）
 *   - 场景增改：销售管理及以上（总管理、系统管理员）（Even E-1203 第四条定了方案 A；销售可在已有场景下写话术，不能增改场景）
 *   - 只读角色（销售教练、只读管理员）一律不能写；兼了销售 / 销售管理的按所兼角色算（P-判定-01 并集）
 */
import { 有业务角色, 是系统管理员, 只读角色, type 谁 } from "./permissions";
import type { 组织 } from "./org-core";
import type { 业务角色 } from "@/lib/sync/dept-policy";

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
 *   - 条线总管理（设了业务线的总管理）：本线 + 通用
 *   - 其余人按自己的业务线：内贸看 内贸 + 通用，外贸看 外贸 + 通用
 *   - 没设业务线的人：只看通用
 * 推断、待核：库里一个人只有一个业务线字段（没有「两线都做」的标记），所以「两线都做」的人现在和「没设线」同样只看通用；
 * Even 说的「两线都做看全部」要等有这个标记再加（加在下面 看全部的人 一处）。业务线为空的老数据不会有（新表，必填），保守按通用处理。
 * 所有话术列表只走这个函数；改规则只改这里。
 */
export function 能看这条话术(me: 谁, org: 组织 | null, 条: { bizLine: string | null }): boolean {
  if (!org) return false;
  if (是系统管理员(me, org) || 有业务角色(me, org, "coach")) return true;
  const 线 = 我的业务线(me, org);
  const 它 = 条.bizLine ?? "通用";
  return 它 === "通用" || (!!线 && 它 === 线);
}

/** 我的业务线（内贸 / 外贸）；没设 = null。新建话术时当默认值，null 时必须手选 */
export function 我的业务线(me: 谁, org: 组织 | null): "内贸" | "外贸" | null {
  return org?.成员.get(me.id)?.line ?? null;
}

/** 看话术库：所有在职登录成员（有企业版组织的人）；页面入口另看功能开关 */
export function 能看话术库(me: 谁, org: 组织 | null): boolean {
  void me;
  return !!org;
}

/** 能新建话术：有写话术角色（或系统管理员）、不是只读角色 */
export function 能写话术(me: 谁, org: 组织 | null): boolean {
  if (!org || 只读角色(me, org)) return false;
  return 是系统管理员(me, org) || 有业务角色(me, org, ...话术口径.写话术角色);
}

/** 能改 / 删这一条：能写话术，且（条目是自己建的，或有管全部话术的角色 / 系统管理员） */
export function 能改话术(me: 谁, org: 组织 | null, 条: { createdById: string }): boolean {
  if (!能写话术(me, org) || !org) return false;
  return 条.createdById === me.id || 是系统管理员(me, org) || 有业务角色(me, org, ...话术口径.管全部话术角色);
}

/** 能增改场景字典（新增、改名、停用）：销售管理及以上，只读角色不行 */
export function 能管场景(me: 谁, org: 组织 | null): boolean {
  if (!org || 只读角色(me, org)) return false;
  if (是系统管理员(me, org)) return true;
  return !话术口径.场景仅系统管理员 && 有业务角色(me, org, ...话术口径.管场景角色);
}
