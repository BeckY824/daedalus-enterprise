/**
 * 停用下级建的客户 / 项目的「看得到」条件（T-0565 ①②，F-086）：纯条件、不读库、不带名单。
 * 以前是先读库拼编号名单再 IN（名单要截 2000 条、c2 上大半看不到）；现在把人并进市场相关客户 / 市场项目条件 / 看得到的项目，库里按条件筛，不设条数上限。
 * 客户 = 创建人是他、或他建的项目（同下面「项目」那条：不在回收站、不在公海、没离职交接走）挂着的客户；都要不在公海、没有「从他转出的离职交接」换负责人记录（CustomerOwnerLog kind = deactivate）。
 * 项目挂在别人建的客户上、项目离职交接走了：客户不再因此对旧上级可见（T-0565 审后第 4 轮）。
 * 项目 = 创建人是他、不在回收站、不在公海、没有「从他转出的离职交接」转让痕（交接痕条件）。offboard-scope.ts 客户端也 import，只引纯常量 pool-cond（仅类型 import，无服务端依赖）
 */
import { 项目不在公海 } from "@/lib/project-core/pool-cond";

type 条件 = Record<string, unknown>;
/**
 * 离职交接痕只认系统写的（T-1041 单 5，设计 3.6）：sysKind 是离职交接；老行（sysKind 空）照旧认文字开头，但只认早于切换时刻的。
 * 切换时刻 = 打开「原因填写」开关时写进 Setting（capability-store 记交接痕起点），没有这个键 = 没切换过，老行全认。
 * 停用建项目条件 是同步取用的 where，读不了库：settings.ts 读整张设置表后换进进程里（同 pending-claim-start.ts）
 */
export const 交接痕种类 = "离职交接";
export const 交接痕起键 = "entOffboardSysKindStartAt";
const g = globalThis as unknown as { __交接痕起?: Date | null };
export function 从设置换上交接痕起点(取: (key: string) => string | undefined): void {
  let 起: Date | null = null;
  try {
    const v: unknown = JSON.parse(取(交接痕起键) ?? "null");
    if (typeof v === "string" && !Number.isNaN(Date.parse(v))) 起 = new Date(v);
  } catch { /* 存坏了 = 没切换过 */ }
  g.__交接痕起 = 起;
}
/** ProjectNodeLog 上「这行是离职交接」的条件，四处读法共用这一个 */
export function 交接痕条件() {
  const 起 = g.__交接痕起;
  return { kind: "transfer", OR: [{ sysKind: 交接痕种类 }, { sysKind: null, reason: { startsWith: 交接痕种类 }, ...(起 ? { at: { lt: 起 } } : {}) }] };
}

const 没交接 = (他: string) => ({ ownerLogs: { none: { kind: "deactivate", fromOwnerId: 他 } } });

export function 停用建客户条件(人们: readonly string[]): 条件[] {
  return 人们.flatMap((他) => [
    { AND: [{ creator: { userId: 他 } }, { pool: { is: null } }, 没交接(他)] },
    { AND: [{ projects: { some: 停用建项目条件([他])[0] } }, { pool: { is: null } }, 没交接(他)] },
  ]);
}

export function 停用建项目条件(人们: readonly string[]): 条件[] {
  return 人们.map((他) => ({ creatorId: 他, deletedAt: null, ...项目不在公海, logs: { none: { fromOwnerId: 他, ...交接痕条件() } } }));
}
