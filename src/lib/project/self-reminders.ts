/**
 * 发给原负责人本人的系统提醒（超时收回、AI 建档撞号）：按待办标题的结尾认。换负责人不跟着转；进公海不关、出公海不转给领取人（T-1217）。
 * 单放一个文件：project/db.ts、carry-over-db.ts、pool-owner.ts 都要用，放在谁那里都会引成环
 */
import type { Prisma } from "@/generated/prisma";
import { 撞号提醒尾 } from "@/lib/enterprise/contact-format";
import type { 换负责人种类 } from "@/lib/enterprise/owner-log-db";

/** 超时收回提醒的标题结尾 */
export const 收回提醒尾 = "已回到线索公海";
/** 改名前写进库的待办标题还是这个尾巴（只读着认，不再写） */
export const 旧收回提醒尾 = "已回到项目公海";

export function 不跟着转的提醒(kind: 换负责人种类): Prisma.TaskWhereInput[] {
  return [收回提醒尾, 旧收回提醒尾, ...(kind === "deactivate" ? [] : [撞号提醒尾])].map((尾) => ({ NOT: { title: { endsWith: 尾 } } }));
}

/** 进公海时已经被关过、标题接了关闭尾巴的提醒（老数据）：出公海带回时同样不转给领取人 */
export function 不跟着转的提醒带尾(关闭尾: string): Prisma.TaskWhereInput[] {
  return [收回提醒尾, 旧收回提醒尾, 撞号提醒尾].map((尾) => ({ NOT: { title: { endsWith: `${尾}${关闭尾}` } } }));
}
