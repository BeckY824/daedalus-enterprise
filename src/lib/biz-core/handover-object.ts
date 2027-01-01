/** 转让单交的是客户还是单独的项目（T-1777）：审核、通知、留痕、作废共用的说法。纯函数，不查库 */
import { 读ids } from "@/lib/biz-core/handover-db";

type 单 = { kind: string; customerIds: string; projectIds: string };

/** 单独转项目的单：kind 仍是「转让」，没有客户、只有项目。离职单不算（名单可能都是空的） */
export const 是项目单 = (h: 单): boolean => h.kind === "转让" && !读ids(h.customerIds).length && !!读ids(h.projectIds).length;

/** 「3 位客户」/「3 个项目」 */
export const 移交几个 = (h: 单): string => (是项目单(h) ? `${读ids(h.projectIds).length} 个项目` : `${读ids(h.customerIds).length} 位客户`);
export const 移交物 = (h: 单): "项目" | "客户" => (是项目单(h) ? "项目" : "客户");
/** 接手人接不了时发起人能做的：单独转项目的单改不了接手人，只能撤回重发 */
export const 发起人怎么办 = (h: 单): string => (是项目单(h) ? "撤回后重新发起" : "改接手人或撤回");
/**
 * 移交通知点开去哪。客户的单照旧到客户列表；单独转项目的：只有一个、收的人还是它的负责人 → 项目页（等待行、撤回都在那儿），
 * 接手人没接手前看不到项目，去项目列表。还没走完又不止一个的到客户列表顶上的交接条（一笔里几个项目在那儿一起撤）
 */
export const 移交落点 = (h: 单 & { fromUserId: string }, 收: string | null, 在途 = false): string => {
  if (!是项目单(h)) return "/customers";
  const ids = 读ids(h.projectIds);
  if (ids.length === 1 && 收 === h.fromUserId) return `/projects/${ids[0]}`;
  return 在途 ? "/customers" : "/projects";
};
/** 操作日志记到哪种对象上 */
export const 移交审计 = (h: 单) => (是项目单(h)
  ? { entity: "Project" as const, targets: { ids: 读ids(h.projectIds) } }
  : { entity: "Customer" as const, targets: { ids: 读ids(h.customerIds) } });
/** 操作日志 detail 里的名单 */
export const 移交名单 = (h: 单) => (是项目单(h) ? { 项目: 读ids(h.projectIds) } : { 客户: 读ids(h.customerIds) });
