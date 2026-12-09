import { 角色名, type 业务角色 } from "@/lib/sync/dept-policy";

/**
 * 客户详情页计划块的归属标注（E-560 第 6 项）：市场把客户转给销售后，市场留下的计划不搬（P-转-10），
 * 客户页的计划块按客户取、会露出来。负责人不是当前登录人的行：淡显、只读、标出是谁的；自己的行不变。
 * 系统管理员 = 现有权限照旧，仍可操作（只标出归属），不收紧。服务端按本人名下拦在 follow-perm.ts 同事名下事项挡。
 */
export type 归属人 = { name: string; bizRole: string | null };
export type 带归属<T> = T & { 他人: boolean; 可操作: boolean; 标签: string | null };

/** 查不到项目名时的兜底（正常都带名字，E-1011 起标签写项目名 + 当前节点名） */
export const 同事项目标签 = "同事在推的项目";

export function 标计划归属<T extends { ownerId: string; projectId?: string | null }>(
  计划们: T[],
  我: string,
  我是系统管理员: boolean,
  人们: Record<string, 归属人 | undefined>,
  /** E-1005：客户负责人看到的、挂在他看不到的同事项目上的计划；E-1011 起标签写实际「项目名 · 当前节点名」（项目 id → 标签；只露名称，不给项目链接，不露负责人，P-看-12 不变），没带名字的兜底「同事在推的项目」 */
  看不到的项目?: ReadonlySet<string> | ReadonlyMap<string, string>,
): 带归属<T>[] {
  return 计划们.map((p) => {
    if (p.ownerId === 我) return { ...p, 他人: false, 可操作: true, 标签: null };
    if (p.projectId && 看不到的项目?.has(p.projectId)) {
      const 名 = 看不到的项目 instanceof Map ? 看不到的项目.get(p.projectId) : undefined;
      return { ...p, 他人: true, 可操作: 我是系统管理员, 标签: 名 || 同事项目标签 };
    }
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

/**
 * 客户详情页待办计划只留我看得到的（P-看-12、P-界面-62）：没挂项目的（含 P-转-10 市场留下的客户层计划）、
 * 挂在我看得到的项目上的、本人的；其余只数条数，标题、负责人、链接都不给。可见项目 id 用沟通汇总已算好的那一份
 */
export function 滤同事项目计划<T extends { ownerId: string; projectId: string | null }>(
  计划们: T[],
  可见项目: ReadonlySet<string>,
  我: string,
  /** E-1005（Even 12-07）：我是这位客户的负责人 = 客户名下全部计划都看得到内容，一条不藏（只能看，改动由服务端按本人名下拦） */
  客户负责人看全 = false,
): { 留下: T[]; 隐藏数: number; 隐藏: T[] } {
  if (客户负责人看全) return { 留下: 计划们, 隐藏数: 0, 隐藏: [] };
  const 留下 = 计划们.filter((p) => p.projectId == null || p.ownerId === 我 || 可见项目.has(p.projectId));
  const 隐藏 = 计划们.filter((p) => !留下.includes(p));
  return { 留下, 隐藏数: 隐藏.length, 隐藏 };
}

/** 「同事项目上还有 N 条」只数挂在还在推的同事项目上的（P-看-12、P-界面-62 只数同事在推的）：已结束 / 公海里的项目上的不数也不显示。在推项目 id 由调用方按 在推项目条件 查 */
export function 数同事在推项目的计划(隐藏: readonly { projectId: string | null }[], 在推项目: ReadonlySet<string>): number {
  return 隐藏.filter((p) => p.projectId != null && 在推项目.has(p.projectId)).length;
}

/**
 * 客户页待办（Task）行的可操作（E-1005）：客户负责人看得到名下全部待办，只能动自己的；系统管理员照旧全可动；
 * E-1011：只是这位客户上项目负责人的人也一样只能动自己名下的（第四个参数传「客户负责人或项目负责人」）；其余角色行为不变
 */
export function 待办可操作(待办负责人: string, 我: string, 我是系统管理员: boolean, 我只能动自己的: boolean): boolean {
  return 待办负责人 === 我 || 我是系统管理员 || !我只能动自己的;
}
