/** 共享确认：谁是确认人、谁能点同意 / 拒绝。单列出来给消息现况（notice-live.ts）一起用，不带数据层 */
import { 离职直属上级, 是系统管理员of, type 组织 } from "@/lib/project-core/org-core";
import { 系统管理员们 } from "@/lib/biz-core/tri-state-people";

/**
 * 确认人：客户当前负责人（在职）→ 停用 / 离职则他的直属上级（离职上级）→ 没上级则系统管理员们。不存快照：客户交接给新负责人，待确认项自动跟着走。
 * 接手的上级正好是建的人：自己不能批自己建的（能处理 同一条），转系统管理员们（去掉他自己），不然待办落在他头上又点不了
 */
export function 确认人们(org: 组织, 客户负责人: string | null | undefined, 建的人: string): string[] {
  if (客户负责人 && org.成员.has(客户负责人)) return [客户负责人];
  const 上 = 客户负责人 ? 离职直属上级(org, 客户负责人) : null;
  return 上 && 上 !== 建的人 ? [上] : 系统管理员们(org).filter((x) => x !== 建的人);
}

/** 谁能同意 / 拒绝：确认人，和系统管理员（代为共享，E-1136 第 06 条：直属上级不放，负责人停用时才由上级接） */
export function 能处理(org: 组织, 我: string, 客户负责人: string | null | undefined, 建的人: string): boolean {
  // 系统管理员不能批自己建的（客户中途转到他名下的除外：那时他就是客户负责人）
  if (建的人 === 我 && 客户负责人 !== 我) return false;
  return 确认人们(org, 客户负责人, 建的人).includes(我) || 是系统管理员of(org, 我);
}
