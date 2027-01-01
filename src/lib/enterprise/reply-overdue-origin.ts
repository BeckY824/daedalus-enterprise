/** 超时起算：一行换人留痕算不算「别人把它分给他」（从 reply-overdue.ts 拆出，纯函数，规矩见那份文件头） */
import { 待办痕头 } from "@/lib/project-core/carry-tasks";
import { 公海分配痕, 线索公海分配痕, 手动转让痕 } from "@/lib/project-core/transfer-log-text";

/** 分配基准 要看的换人留痕几列（ProjectNodeLog kind transfer / pool-claim） */
export type 换人痕 = { kind: string; userId: string; reason: string | null; fromOwnerId: string | null; toOwnerId: string | null; at: Date };
/** 分配基准 要看的分配记录几列（EntLeadAssign） */
export type 分配行 = { toUserId: string; byUserId: string; createdAt: Date };
/** 分配基准 要看的客户换负责人记录几列（CustomerOwnerLog）：认「跟着客户带过去」的项目 */
export type 客户换人 = { toOwnerId: string | null; at: Date; kind: string; userId: string };

/** 分配入口（assign-actions.ts 分项目给）那行转让留痕原因的开头 */
export const 分配方式痕头 = "分配方式：";
/** 老留痕：项目换人痕和客户换人记录相差不到这几秒、给的是同一个人 = 同一个事务里写的（看那行客户换人是哪种） */
const 随客户秒 = 5;

/**
 * 这一行换人留痕算不算「别人把它分给他」（按分配起算，见文件头）。客户换人们 = 这条项目的客户的换负责人记录
 */
export function 算起算(l: 换人痕, 客户换人们: readonly 客户换人[]): boolean {
  if (!l.toOwnerId || l.userId === l.toOwnerId) return false;
  if (l.kind !== "transfer" && l.kind !== "pool-claim") return false;
  const 因 = l.reason ?? "";
  if ([分配方式痕头, 公海分配痕, 线索公海分配痕, 手动转让痕].some((头) => 因.startsWith(头))) return true;
  // 别的原因都不是分给他：跟着客户转过来、离职交接、随客户转走（carry-tasks.ts）、从回收站恢复、数据脚本……
  if (因 && !因.startsWith(待办痕头)) return false;
  // 只剩待办痕或空。转让：待办痕 = 手动转让（改项目；没碰待办的新留痕记 手动转让痕，上面）；空 = 没带开头的转项目调用（老的离职交接只交项目等），不起算
  if (l.kind === "transfer") return !!因;
  // pool-claim：11-20 以前写的老留痕（那时分线索公海项目、带出公海的都没开头），看同一刻的客户换人
  const 同刻 = 客户换人们.find((c) => c.toOwnerId === l.toOwnerId && Math.abs(c.at.getTime() - l.at.getTime()) <= 随客户秒 * 1000);
  return !同刻 || (同刻.kind === "pool-assign" && 同刻.userId !== l.toOwnerId);
}

/** 两个时刻里晚的：收回时刻已过、提醒还没发的，那次提醒最早也是现在发（T-1815） */
export const 晚的 = (a: Date, b: Date): Date => (a.getTime() > b.getTime() ? a : b);

/** 多给的那 30 分钟从哪一刻起：那次提醒发过的从它起；没发过 = 勾时存下的、按眼下停表重算的原收回时刻（本）、现在，三者最晚。勾过以后关过接收的，本 会往后挪，存下的不会 */
export const 加时起 = (约: { remindedAt: Date | null; callbackAt: Date }, 本: Date | null, 现在: Date): Date =>
  约.remindedAt ?? 晚的(晚的(约.callbackAt, 本 ?? 现在), 现在);

/**
 * 没联系上（T-1815）：从 起（那次提醒发出的时刻，没发过 = 预计发的时刻）再给 30 分钟，几时收回。说明、回执、提醒、首页倒计时都用它，和实际收走同一个算法：
 * 按人停表接管的（停起 有值、起 不早于它）按引擎算，null = 现在停着、走不满，写给人看的地方不写钟点；没接管 = 旧()。
 * 动态引 stop-clock-settings：它会引回 reply-overdue.ts
 */
export async function 加时后收回(人: string, 起: Date, s: { 按分配: boolean; since: Date; 照常: boolean }, 现在: Date, 停起: Date | null, 旧: () => Date): Promise<Date | null> {
  if (!停起) return 旧();
  const { 停表该做 } = await import("./stop-clock-settings");
  const r = await 停表该做(人, { 按分配: s.按分配, since: s.since, overdueAt: 起, overdue2At: s.按分配 ? 起 : null, 夜里照常: s.照常 }, 现在, 停起, true);
  return r ? r.收回 : 旧();
}
