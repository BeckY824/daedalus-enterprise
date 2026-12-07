import { 角色名, type 业务角色 } from "@/lib/sync/dept-policy";
import type { 组织 } from "@/lib/enterprise/org-core";
import { 是系统管理员 } from "@/lib/enterprise/permissions";

/**
 * 客户详情页计划块的归属标注（E-560 第 6 项）：市场把客户转给销售后，市场留下的计划不搬（P-转-10），
 * 客户页的计划块按客户取、会露出来。负责人不是当前登录人的行：淡显、只读、标出是谁的；自己的行不变。
 * 系统管理员 = 现有权限照旧，仍可操作（只标出归属），不收紧。服务端动作的权限不在这里动。
 */
export type 归属人 = { name: string; bizRole: string | null };
export type 带归属<T> = T & { 他人: boolean; 可操作: boolean; 标签: string | null };

export function 标计划归属<T extends { ownerId: string }>(
  计划们: T[],
  我: string,
  我是系统管理员: boolean,
  人们: Record<string, 归属人 | undefined>,
): 带归属<T>[] {
  return 计划们.map((p) => {
    if (p.ownerId === 我) return { ...p, 他人: false, 可操作: true, 标签: null };
    const 人 = 人们[p.ownerId];
    const 角色 = 人?.bizRole ? 角色名[人.bizRole as 业务角色] : undefined;
    const 的 = `${人?.name ?? "其他人"}的计划`;
    return { ...p, 他人: true, 可操作: 我是系统管理员, 标签: 角色 ? `${角色} · ${的}` : 的 };
  });
}

/** 待办卡标题的数：别人名下的计划仍列出但不进数（客户口径：市场留下的计划不能算进销售的工作量）；系统管理员也只数本人的，和首页、计划页同口径（可操作只管按钮） */
export function 计入待办数的计划<T extends { 他人?: boolean }>(计划们: T[]): T[] {
  return 计划们.filter((p) => !p.他人);
}

/** 待办（Task）同口径：卡头 N 只数自己的，别人名下的（上级等看卡时列出的）不进数（12-07）；没标 他人 = 本人 */
export function 计入待办数的待办<T extends { 他人?: boolean }>(待办们: T[]): T[] {
  return 待办们.filter((t) => !t.他人);
}

/**
 * 客户详情页待办计划只留我看得到的（P-看-12、P-界面-62）：挂在我看得到的项目上的、本人的；其余只数条数，标题、负责人、链接都不给。
 * 没挂项目的：默认照给（含 P-转-10 市场留下的客户层计划）；传了 藏无项目 时（E-925，Even 选 A：客户负责人看到别人名下不挂项目的计划也动不了、
 * 还会误以为是自己的事）别人名下的也进隐藏（含市场 / 渠运转客户时留下的，E-927 Even 选 A：例外人名单恒空，字段留着不动接口）。可见项目 id 用沟通汇总已算好的那一份
 */
export function 滤同事项目计划<T extends { ownerId: string; projectId: string | null }>(
  计划们: T[],
  可见项目: ReadonlySet<string>,
  我: string,
  藏无项目?: { 例外人: ReadonlySet<string> } | null,
): { 留下: T[]; 隐藏数: number; 隐藏: T[] } {
  const 留下 = 计划们.filter((p) => {
    if (p.ownerId === 我) return true;
    if (p.projectId == null) return !藏无项目 || 藏无项目.例外人.has(p.ownerId);
    return 可见项目.has(p.projectId);
  });
  const 隐藏 = 计划们.filter((p) => !留下.includes(p));
  return { 留下, 隐藏数: 隐藏.length, 隐藏 };
}

/** 「同事还有 N 条待办」：挂在还在推的同事项目上的 + 别人名下不挂项目的（P-看-12、P-界面-62 项目只数同事在推的）：已结束 / 公海里的项目上的不数也不显示。在推项目 id 由调用方按 在推项目条件 查 */
export function 数同事在推项目的计划(隐藏: readonly { projectId: string | null }[], 在推项目: ReadonlySet<string>): number {
  return 隐藏.filter((p) => p.projectId == null || 在推项目.has(p.projectId)).length;
}

/**
 * 「谁触发隐藏不挂项目的同事计划」唯一的一份口径（E-925）：客户页、AI 查客户详情、AI 通用查数、服务端写计划的挡共用，不再各写一遍。
 * 我是这位客户的负责人、又不是系统管理员（销售、销售管理、总管理当了客户负责人都算）→ 返回 { 例外人 }（E-927：市场 / 渠运留下的也藏、只计数，例外人恒空）；
 * 其余（不是客户负责人、系统管理员、组织读不到）→ null = 不藏。项目负责人 B 不是客户负责人 → null
 */
export function 藏无项目of(
  org: 组织 | null,
  我: { id: string; role?: string },
  客户负责人id: string | null | undefined,
  计划人们: Iterable<string>,
): { 例外人: Set<string> } | null {
  if (!org || !客户负责人id || 客户负责人id !== 我.id || 是系统管理员(我, org)) return null;
  void 计划人们;
  return { 例外人: new Set<string>() };
}
