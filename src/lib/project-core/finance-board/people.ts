/** 财务名单和「可标已开票」的人（T-1056）。纯函数；老调用方照旧从 lib/enterprise/permissions.ts 引 */
// 走轻量入口：permissions.ts 会进浏览器包，不能直接引 @/lib/capability
import { 新功能开着 } from "@/lib/new-feature-gate";
import type { 组织 } from "@/lib/project-core/org-core";

/** 开票列表能进的财务（客户 E-618 定：按人写死，加人须客户点头后改这里） */
export const 开票列表财务 = new Set(["cd4eh1t1dxiqop5iqcxxrhn83", "cac5a486e2a309fe20889da44"]);
/**
 * 财务的人（客户 E-373「开这个权限的人只限系统管理员和财务，别摊到销售」；E-375 定认法）：按成员资料认，占一样就算——
 * 账号的职位（User.title，去首尾空格）含「财务」（如「财务」「财务主管」），或所在部门 / 往上任一级部门名含「财务」。
 * 职位空着的以部门为准；部门不在财务部但职位写「财务」的也算
 */
export function 财务的(org: 组织 | null, id: string): boolean {
  if (!org) return false;
  if (org.成员.get(id)?.职位?.includes("财务")) return true;
  const 走过 = new Set<string>();
  for (let d = org.成员.get(id)?.deptId ?? null; d && !走过.has(d); d = org.部门.get(d)?.parentId ?? null) {
    走过.add(d);
    if (org.部门.get(d)?.name.includes("财务")) return true;
  }
  return false;
}
/**
 * 在不在财务名单（T-1056）：设置里存过就只认存的（finance-board 开着才认，人都走了也不回到写死的两位），没存过 = 上面写死的两位。
 * 存过的每次用时再判一遍财务身份（转成销售的不再算），写死的两位照旧。判财务一律用这个，别直接查 开票列表财务。
 * finance-board 开着时，没有业务角色的人（含写死的两位）一律不算：他按岗位账号处理（finance-people-fill.ts）
 */
const 财务板块开 = (): boolean => 新功能开着("finance-mgmt") && 新功能开着("finance-board"); // 开关同 finance-board/switch.ts，现判
export const 在财务名单 = (id: string, org: 组织 | null): boolean => (财务板块开() ? 板块开着时在名单(id, org) : 开票列表财务.has(id));
/** 板块开着时的认法。打开脚本要在打开前按这个核，所以单拎出来，不看开关 */
export const 板块开着时在名单 = (id: string, org: 组织 | null): boolean => {
  if (org && !org.成员.get(id)?.角色们.length) return false;
  const 存的 = org?.指定人?.财务;
  return 存的 ? 存的.has(id) && (开票列表财务.has(id) || 财务的(org, id)) : 开票列表财务.has(id);
};
/** 可标已开票的人（T-1056）：财务板块开着 = 财务名单里在职的，两份合一；关着 = 设置「可标已开票」存的那份。读名单一律用这个，别直接读 org.可标已开票 */
export const 可标已开票的人 = (org: 组织 | null): string[] => (!org ? [] : 财务板块开() ? [...org.成员.keys()].filter((id) => 板块开着时在名单(id, org)) : [...(org.可标已开票 ?? [])]);
/** 这一位在不在上面那份里。逐个项目判「能不能看金额」走这里：不把全员过一遍（T-1575，渠道页 8 万多个项目各扫一遍全员要几十秒） */
export const 是可标已开票的人 = (org: 组织 | null, id: string): boolean => (!org ? false : 财务板块开() ? org.成员.has(id) && 板块开着时在名单(id, org) : [...(org.可标已开票 ?? [])].includes(id));
