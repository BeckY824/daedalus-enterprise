/**
 * T-1214 领取并保存：让 领取（customers/pool-actions.ts）在它那一个事务里顺带建项目 / 记沟通。
 * 走服务端异步上下文而不是参数：领取 是浏览器能直接调的动作，客户端给不了这里的任何一样。领取的拦法一条不少。
 */
import { 全进程上下文 } from "@/lib/process-als";
import type { Prisma } from "@/generated/prisma";

export type 顺带的 = {
  /** 只走完进门的拦法就回来，什么都不写 */
  预检?: true;
  /** 要建项目：不自动补潜客培育 */
  不补培育?: true;
  /** 超持有上限那句「超了上限，」后面那半句 */
  超限尾?: string;
  /** 和出公海同一个事务；抛错整笔回滚、客户仍在公海 */
  然后?: (tx: Prisma.TransactionClient, 出: { 到: readonly unknown[]; 记下: { 培育?: string[] } }) => Promise<void>;
};
export const 领取顺带 = 全进程上下文<顺带的>("T-1214 领取顺带");
