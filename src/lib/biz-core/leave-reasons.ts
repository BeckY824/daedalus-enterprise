/** 离职理由和系统操作人字符串（T-1798） */


/** 离职交接放进来的那两句（lib/biz-core/offboard-db.ts）。这里抄一份不引过来：那边引了 prisma，浏览器用不了 */
export const 离职理由们: readonly string[] = ["成员停用，放进公海", "成员停用，放回项目公海", "成员停用，从回收站恢复时放进公海"];

/** 超时回收在项目留痕里记的操作人（lib/project-core/timeout.ts 系统） */
export const 系统操作人 = "system";
