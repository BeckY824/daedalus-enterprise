/**
 * 企业版「分配方式谁能用」（2026-10-27）：分配方式字典的每一项，按业务角色勾谁能用。
 *
 * 默认照 10-27 会上定的：销售只有指定分配、个人自持；市场除个人自持外都有。
 * 其他角色 10-28 改成指定分配、公海捞取（全员都能新建线索；之前一样都没有 = 建不了线索）。管理员已存过的不动。
 * 11-01 会议 §1 / §3：分配方式按角色给默认值（市场 → 自动分配，销售 → 个人自持，其他 → 暂不分配），用户能改；
 * 所以「自动分配」「暂不分配」默认谁都能用（销售选自动分配要再确认一次，见 assign-line.ts 销售自动分确认）。
 * 11-09：销售成员的「指定」「自动」默认关，只留个人自持、暂不分配（每条资源都珍贵；销售管理不变，照旧能指定、自动）。
 * 只改默认：管理员已存过的照存的算。
 * 这张「谁能用」表的分组：市场 = 市场管理；销售 = 销售管理 + 销售成员；其他 = 渠道运营 + 项目组员。
 * （默认值那边的「市场」口径更宽：市场管理 + 渠运 + 按部门认的市场成员，X-93，见 assign-line.ts 默认分配方式）
 * - 总管理、管理员每样都能用，不受这张表管；11-01 起账号管理员（老板）不再单独放行，没设业务角色的一样都不能用。
 * - 后来加的选项默认谁都能用（没有对应的操作，管不着）。
 * 存 Setting `enterprise.assign_use`：{ 选项 id: 业务角色[] }，没存的项 = 默认。
 * 纯数据和纯函数，客户端组件也 import；读库、存库在 dict.ts。
 */
import { 角色名, 是兼管理员们, type 业务角色 } from "@/lib/role-policy";
import type { 组织 } from "@/lib/project-core/org-core";

/** 能勾的业务角色；总管理、管理员总能用，不列 */
export const 分配可选角色 = ["marketing_mgr", "sales_mgr", "sales", "channel_ops", "project_ops"] as const satisfies readonly 业务角色[];
export type 分配可选角色 = (typeof 分配可选角色)[number];

const 市场: 分配可选角色[] = ["marketing_mgr"];
const 销售: 分配可选角色[] = ["sales_mgr", "sales"];
const 其他: 分配可选角色[] = ["channel_ops", "project_ops"];

/** 分配方式字典默认五项的固定 id（dict.ts 默认id("assign", i)），改名不变 */
export const 分配方式id = { 指定: "dict-assign-0", 自动: "dict-assign-1", 公海捞取: "dict-assign-2", 暂不分配: "dict-assign-3", 个人自持: "dict-assign-4" } as const;

export const 分配默认谁能用: Readonly<Record<string, readonly 分配可选角色[]>> = {
  [分配方式id.指定]: [...市场, "sales_mgr", ...其他],
  [分配方式id.自动]: [...市场, "sales_mgr", ...其他],
  [分配方式id.公海捞取]: [...市场, ...其他],
  [分配方式id.暂不分配]: [...市场, ...销售, ...其他],
  [分配方式id.个人自持]: [...销售],
};

export type 分配谁能用配置 = Record<string, 分配可选角色[]>;
export const 分配谁能用key = "enterprise.assign_use";


/** 存的值读回来：不认识的角色丢掉、重复的去掉；存坏了当没存（= 默认） */
export function 规整分配谁能用(v: unknown): 分配谁能用配置 {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const 出: 分配谁能用配置 = {};
  for (const [id, xs] of Object.entries(v as Record<string, unknown>)) {
    if (Array.isArray(xs)) 出[id] = 分配可选角色.filter((r) => xs.includes(r));
  }
  return 出;
}

/** 这一项哪几类能用（总管理、管理员不算在内）；"所有人" = 后加的、没设过的 */
export function 谁能用(id: string, 配置: 分配谁能用配置): readonly 分配可选角色[] | "所有人" {
  return 配置[id] ?? 分配默认谁能用[id] ?? "所有人";
}

export function 能用分配方式(org: 组织, 我: { id: string; role: string }, id: string, 配置: 分配谁能用配置): boolean {
  const 们 = org.成员.get(我.id)?.角色们;
  if (!们?.length) return false;
  if (们.includes("director") || (们.includes("admin") && !是兼管理员们(们))) return true; // 兼管理员往下按所兼角色走（并集，P-角色-02）
  const 能 = 谁能用(id, 配置);
  // 兼几个角色的（10-27），哪个角色能用都算
  return 能 === "所有人" || 们.some((r) => 能.includes(r as 分配可选角色));
}

/** 挡住时那句：「指定分配」只有总管理、管理员和市场管理、销售管理能用 */
export function 谁能用的话(id: string, 名: string, 配置: 分配谁能用配置): string {
  const 能 = 谁能用(id, 配置);
  const 列 = 能 === "所有人" ? [] : 能.map((r) => 角色名[r]);
  return `「${名}」只有总管理、管理员${列.length ? `和${列.join("、")}` : ""}能用`;
}
