/** 待分配占位的拦法：记沟通、推进、删除这几处都要用，项目这块也引，所以放底座 */
import { 占着待分配 } from "@/lib/biz-core/permissions";
export { 待分配不能动 } from "@/lib/biz-core/await-assign-text";

/**
 * 待分配期间占着负责人一格的人（建的人）只能看和改字段，不能初判、推进、删除（P-转-21、X-68，11-10 定）。
 * 是 = 拦。认的是占位的人（ownerId），不是 creatorId：离职交接后接手人占着的待分配同样拦。
 * 能分配的人、系统管理员不是占位的人，照各自原来的权限；进了公海（pooledAt）的不算待分配
 */
export function 待分配占位(me: { id: string }, p: { ownerId: string; awaitAssignAt?: Date | null; pooledAt?: Date | null }): boolean {
  return 占着待分配(me, p);
}
