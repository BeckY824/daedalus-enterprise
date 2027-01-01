/**
 * 停用下属名下的项目，原上级只读可见（总控 12-17 定，X-04 列表 = 详情；visibility.ts 数据层 11-18 审核 P1-12 / M-公海-50）。
 * 「写集合」= 自己 + 按业务线滤过的实线下属，数据层 组织范围of 和详情 能看项目原路径 共用这一个函数，不各算一份。
 * 只放「看」：编辑 / 转让 / 推进照旧按在职成员判，接手走离职交接（P-转-14）。
 */
import { 全部下级, 管理员类别们of, type 组织 } from "@/lib/project-core/org-core";
import { 业务线放行, 市场管理看的下级 } from "@/lib/biz-core/permissions";
import { 条线范围of } from "@/lib/biz-core/line-viewer";
import { 前任们of, 接任可看的人们 } from "@/lib/project-core/post-handover-core";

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

const 停用可看缓存 = new WeakMap<组织, Map<string, ReadonlySet<string>>>();

/**
 * 我（作为停用前直属上级）看得到的停用者们（不判角色）：
 *  ① 停用前直属上级就是我的（T-0565 ①）；
 *  ② 我接任过的原岗位人（含多级链 A→B→C，C 也算 A；T-0565② / E-1456，登记见 EntPostHandover）的停用下属，只认登记当时已停用的那份快照
 *     （审后修复 R2：原岗位人调岗后新岗位下、登记之后才停用的人不算），且他的停用前直属上级仍是那位前任。
 * 只往「前任」方向放，不往上级放：接任者的上级不因此多看，同级、原岗位人的别的下属都不沾。组织对象一次请求内不变，同一人只算一遍
 */
export function 停用可看集(org: 组织, 我: string): ReadonlySet<string> {
  let 按人 = 停用可看缓存.get(org);
  if (!按人) { 按人 = new Map(); 停用可看缓存.set(org, 按人); }
  const 有的 = 按人.get(我);
  if (有的) return 有的;
  const 出 = new Set<string>();
  const 前任 = org.接任来源 ? 前任们of(org.接任来源, 我) : undefined;
  const 快 = 前任?.size ? 接任可看的人们(org.接任来源, org.接任快照, 我) : undefined;
  for (const [停用, 上] of org.离职上级 ?? []) if (上 === 我 || (!!快?.has(停用) && !!前任?.has(上))) 出.add(停用);
  按人.set(我, 出);
  return 出;
}

/**
 * 停用（离职）下级建的客户 / 项目，停用前直属上级（市场管理）只读可见（T-0565 ①，F-086，Even E-1432 同意）。
 * 市场管理本来就看得到直属下级建的（P-看-04），下级停用后他不在 org.成员 里，这一圈就丢了；这里补回：
 * 停用者手填的直属上级（org.离职上级，= EntMember.managerId）就是我、或他在我接任登记的快照里（停用可看集）、我是市场管理。只认直属一级，不逐级；接任者的上级不沾。
 * 数据层（visibility.ts 算原 按条件并进 市场相关客户 / 看得到的项目，客户列表、号码搜、全局搜、详情、首页、AI、导出都走那一份）和
 * 详情判定（permissions.ts 能看项目原路径）共用这一个函数，不各页另判。交接走的那部分另判（见 离职交接走了）
 */
export function 停用直属下属们(org: 组织, 我: string): string[] {
  if (!org.离职上级?.size || !管理员类别们of(org, 我).has("市场管理")) return [];
  return [...停用可看集(org, 我)];
}

/** 这位停用者是不是我看得到的停用下属（直属上级是我、或在我的接任快照里；且我是市场管理） */
export function 是停用直属上级(org: 组织, 我: string, 停用者: string | null | undefined): boolean {
  return !!停用者 && !!org.离职上级?.size && 停用可看集(org, 我).has(停用者) && 管理员类别们of(org, 我).has("市场管理");
}

/**
 * 项目是不是已经由离职交接从这位停用者名下转走了：转让痕（ProjectNodeLog kind = transfer）里有一行「从他转出、原因是离职交接」。
 * 交接走了就按新负责人走，旧上级不再因为「下级建的」看到（T-0565 ②）；转让痕的读法同 carry-over-db 还项目。
 * 没带转让痕（undefined）= 能看项目 判看不到（审后必改 b，漏带只会多挡）；带空数组 = 没交接过：详情页、费用判定懒取转让痕带上（market-view-db 读离职交接自）；列表、按编号读的真挡在数据层（offboard-creator.ts 条件）
 */
export function 离职交接走了(创建人: string | null | undefined, 交接转出自: readonly string[] | undefined): boolean {
  return !!创建人 && !!交接转出自?.includes(创建人);
}
