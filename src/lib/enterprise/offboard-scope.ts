/**
 * 停用下属名下的项目，原上级只读可见（总控 12-17 定，X-04 列表 = 详情；visibility.ts 数据层 11-18 审核 P1-12 / M-公海-50）。
 * 「写集合」= 自己 + 按业务线滤过的实线下属，数据层 组织范围of 和详情 能看项目原路径 共用这一个函数，不各算一份。
 * 只放「看」：编辑 / 转让 / 推进照旧按在职成员判，接手走离职交接（P-转-14）。
 */
import { 全部下级, type 组织 } from "./org-core";
import { 业务线放行, 市场管理看的下级 } from "./permissions";
import { 条线范围of } from "./line-viewer";

const 缓存 = new WeakMap<组织, Map<string, ReadonlySet<string>>>();

/** 自己 + 实线下属（按我的业务线滤）；不含虚线。组织对象一次请求内不变，同一人只算一遍；返回只读集合 */
export function 写集合of(org: 组织, 我: string): ReadonlySet<string> {
  let 按人 = 缓存.get(org);
  if (!按人) { 按人 = new Map(); 缓存.set(org, 按人); }
  const 有的 = 按人.get(我);
  if (有的) return 有的;
  const 出 = new Set<string>([我, ...[...全部下级(org, 我).实线].filter((x) => 业务线放行(org, 我, { ownerId: x }))]);
  按人.set(我, 出);
  return 出;
}

/** 负责人是停用账号、其停用前上级在我的写集合内 → 只读可见 */
export function 停用下属的项目原上级可看(org: 组织, 我: string, ownerId: string): boolean {
  const 上 = org.离职上级?.get(ownerId);
  return !!上 && 写集合of(org, 我).has(上);
}

/**
 * 条线总管理的「创建人在本线」那条客户路径（P-看-18）并入市场管理看的下级（逐级含虚线，同详情 能看项目 的市场管理那支）：
 * 人们 = 本线的人 ∪ 市场管理下级；两样都没有 = null。visibility.ts 带条线建的 用
 */
export function 条线并市管(org: 组织, 我: string, 是市场管理: boolean): { 人们: string[] } | null {
  const 线 = 条线范围of(org, 我);
  const 市管 = 是市场管理 ? [...市场管理看的下级(org, 我)] : [];
  return 线 || 市管.length ? { 人们: [...new Set([...(线?.人们 ?? []), ...市管])] } : null;
}
