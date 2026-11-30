import { 角色名, type 业务角色 } from "@/lib/sync/dept-policy";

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

/** 待办卡标题的数：别人名下的计划仍列出但不进数（客户口径：市场留下的计划不能算进销售的工作量）；系统管理员看全部照旧（可操作 = true） */
export function 计入待办数的计划<T extends { 他人?: boolean; 可操作?: boolean }>(计划们: T[]): T[] {
  return 计划们.filter((p) => !p.他人 || !!p.可操作);
}
