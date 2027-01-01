import type { Prisma } from "@/generated/prisma";

/**
 * 项目在不在线索公海的统一 Prisma 条件（M-公海-01：项目 pooledAt 非空即在线索公海；客户公海另走 CustomerPool，不在这里）。
 * 只含 pooledAt 一句，不夹软删等附带条件（老手写本来就只有这一句，附带条件由各处自己并）。
 * 新代码不要再手写 `pooledAt: null` / `{ not: null }`，tests/project-pool-cond-guard.test.ts 会拦；用法：`where: { ...项目不在公海, result: null }`。
 */
export const 项目不在公海: Prisma.ProjectWhereInput = Object.freeze({ pooledAt: null });
/** 一条刚建好、还没存进库的项目在「公海」这一格的样子（拿去问「建好后能不能……」用，不是查询条件） */
export const 新建时不在公海 = Object.freeze({ pooledAt: null });
export const 项目在公海: Prisma.ProjectWhereInput = Object.freeze({ pooledAt: { not: null } });
