/**
 * 停用下级建的客户 / 项目的「看得到」条件（T-0565 ①②，F-086）：纯条件、不读库、不带名单。
 * 以前是先读库拼编号名单再 IN（名单要截 2000 条、c2 上大半看不到）；现在把人并进市场相关客户 / 市场项目条件 / 看得到的项目，库里按条件筛，不设条数上限。
 * 客户 = 创建人是他、或他建的项目（同下面「项目」那条：不在回收站、不在公海、没离职交接走）挂着的客户；都要不在公海、没有「从他转出的离职交接」换负责人记录（CustomerOwnerLog kind = deactivate）。
 * 项目挂在别人建的客户上、项目离职交接走了：客户不再因此对旧上级可见（T-0565 审后第 4 轮）。
 * 项目 = 创建人是他、不在回收站、不在公海、没有「从他转出、原因是离职交接」的转让痕。offboard-scope.ts 客户端也 import，只引纯常量 pool-cond（仅类型 import，无服务端依赖）
 */
import { 项目不在公海 } from "@/lib/project/pool-cond";

type 条件 = Record<string, unknown>;
const 没交接 = (他: string) => ({ ownerLogs: { none: { kind: "deactivate", fromOwnerId: 他 } } });

export function 停用建客户条件(人们: readonly string[]): 条件[] {
  return 人们.flatMap((他) => [
    { AND: [{ creator: { userId: 他 } }, { pool: { is: null } }, 没交接(他)] },
    { AND: [{ projects: { some: 停用建项目条件([他])[0] } }, { pool: { is: null } }, 没交接(他)] },
  ]);
}

export function 停用建项目条件(人们: readonly string[]): 条件[] {
  return 人们.map((他) => ({ creatorId: 他, deletedAt: null, ...项目不在公海, logs: { none: { kind: "transfer", fromOwnerId: 他, reason: { startsWith: "离职交接" } } } }));
}
