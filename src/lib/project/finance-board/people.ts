/** 财务名单和「可标已开票」的人（T-1056）。纯函数；老调用方照旧从 lib/enterprise/permissions.ts 引 */
// 走轻量入口：permissions.ts 会进浏览器包，不能直接引 @/lib/capability
import { 新功能开着 } from "@/lib/new-feature-gate";
import type { 组织 } from "@/lib/enterprise/org-core";

/** 开票列表能进的财务（客户 E-618 定：按人写死，加人须客户点头后改这里） */
export const 开票列表财务 = new Set(["cd4eh1t1dxiqop5iqcxxrhn83", "cac5a486e2a309fe20889da44"]);
/** 在不在财务名单（T-1056）：设置里存过就按存的（finance-board 开着才认），没存过 = 上面写死的两位。判财务一律用这个，别直接查 开票列表财务 */
const 财务板块开 = (): boolean => 新功能开着("finance-mgmt") && 新功能开着("finance-board"); // 开关同 finance-board/switch.ts，现判
export const 在财务名单 = (id: string, org: 组织 | null): boolean => ((财务板块开() ? org?.指定人?.财务 : undefined) ?? 开票列表财务).has(id);
/** 可标已开票的人（T-1056）：财务板块开着 = 财务名单里在职的，两份合一；关着 = 设置「可标已开票」存的那份。读名单一律用这个，别直接读 org.可标已开票 */
export const 可标已开票的人 = (org: 组织 | null): string[] => (!org ? [] : 财务板块开() ? [...org.成员.keys()].filter((id) => 在财务名单(id, org)) : [...(org.可标已开票 ?? [])]);
