/** 转让单交的是客户还是单独的项目（T-1777）：审核、通知、留痕、作废共用的说法。纯函数，不查库 */
import { 读ids } from "./handover-db";

type 单 = { kind: string; customerIds: string; projectIds: string };

/** 单独转项目的单：kind 仍是「转让」，没有客户、只有项目。离职单不算（名单可能都是空的） */
export const 是项目单 = (h: 单): boolean => h.kind === "转让" && !读ids(h.customerIds).length && !!读ids(h.projectIds).length;

/** 「3 位客户」/「3 个项目」 */
export const 移交几个 = (h: 单): string => (是项目单(h) ? `${读ids(h.projectIds).length} 个项目` : `${读ids(h.customerIds).length} 位客户`);
export const 移交物 = (h: 单): "项目" | "客户" => (是项目单(h) ? "项目" : "客户");
/** 操作日志记到哪种对象上 */
export const 移交审计 = (h: 单) => (是项目单(h)
  ? { entity: "Project" as const, targets: { ids: 读ids(h.projectIds) } }
  : { entity: "Customer" as const, targets: { ids: 读ids(h.customerIds) } });
/** 操作日志 detail 里的名单 */
export const 移交名单 = (h: 单) => (是项目单(h) ? { 项目: 读ids(h.projectIds) } : { 客户: 读ids(h.customerIds) });
