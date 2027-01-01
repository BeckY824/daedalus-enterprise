/**
 * 企业版「市场成员」（2026-10-31 定）：市场部门的人建的、负责过的客户，转给销售以后他还看得到（只读）。
 *
 * - 市场部门：组织规则里设一组部门（连下级部门）；没设 = 名字带「市场」的部门和它们的下级。
 * - 市场成员：在职、部门在市场部门里的人（组织里只有在职的人），再加上逐人设的（11-01：岗位调整试行期的人，部门不动也算市场成员）。
 * - 市场成员看得到（11-04 用户定，替代 10-31 那版）：自己负责的客户，加上自己创建（CustomerCreator）、已经有负责人（不在公海）的客户；
 *   公海里没负责人的不算（公海只在「公海」页签看）。渠道负责人、建过 / 负责过它的项目这两条路 11-04 起不再算。
 *   项目同理（permissions.ts 能看项目、team-scope.ts 看得到的项目）：自己负责的，加上自己建的、负责人不为空（不在公海）的；
 *   市场管理（bizRole marketing_mgr）看得到自己直属下级按上面算得到的，加上直属下级建的项目（线索），不管什么状态（11-05 客户定）。
 * - 「看得到」= 只读：不能改、不能记沟通、不能转、不能领；原来就能改的不降。只在企业版、「按组织看客户」开着时生效，线索照旧。
 *
 * 设置页的客户端组件也 import（部门多选），这里只放纯数据和纯函数，别 import prisma；读库、算范围在 visibility.ts。
 */
import { 是市场成员of, type 组织 } from "@/lib/project-core/org-core";
import type { 组织部门 } from "@/lib/project-core/org-tree";
import { 停用建客户条件 } from "@/lib/offboard-creator";

/** Setting：市场部门的编号数组；没存 / 存的不对 = 按名字带「市场」认 */
export const 市场部门key = "enterprise.market_depts";
/** Setting：逐人设的市场成员（用户编号数组，11-01）；没存 = 没有 */
export const 市场成员key = "enterprise.market_users";
export const 市场只读话 = "这是市场成员相关的客户：只能看，不能改、不能转";

/** 存的、交来的都过一遍：去重、去空，不是数组 = null（按默认） */
export function 规整市场部门(x: unknown): string[] | null {
  if (!Array.isArray(x)) return null;
  return [...new Set(x.filter((v): v is string => typeof v === "string" && v.trim() !== "").map((v) => v.trim()))];
}

/** 市场部门（连下级）：设了且还有在的部门按设的，不然按名字带「市场」的 */
export function 市场部门们(部门: ReadonlyMap<string, Pick<组织部门, "id" | "name" | "parentId">>, 设的: readonly string[] | null): Set<string> {
  const 设 = (设的 ?? []).filter((id) => 部门.has(id));
  const 种子 = 设.length ? 设 : [...部门.values()].filter((d) => d.name.includes("市场")).map((d) => d.id);
  const 子 = new Map<string, string[]>();
  for (const d of 部门.values()) if (d.parentId) 子.set(d.parentId, [...(子.get(d.parentId) ?? []), d.id]);
  const 出 = new Set<string>();
  const 走 = [...种子];
  while (走.length) {
    const id = 走.pop()!;
    if (出.has(id)) continue; // 成环的部门也只走一遍
    出.add(id);
    走.push(...(子.get(id) ?? []));
  }
  return 出;
}

/**
 * 市场成员：按业务角色认（Even E-856 / 业务负责人 E-858 定，12-04）——就是 是市场成员of：业务角色含 marketing_mgr 市场管理 或 channel_ops 渠道运营、
 * 不兼 sales 销售 / sales_mgr 销售管理、没设「只看某人」。以前按「市场部门 + 逐人设的」认；c2 今天两种认法是同一批人，改完无人变化。
 * 设置页「市场部门」「逐人设的市场成员」两项因此不再起作用（参数 设的 / 设的人 留着只为兼容旧调用，一律忽略），设置页那两块已标注
 */
export function 市场成员们(org: 组织, _设的?: readonly string[] | null, _设的人: readonly string[] | null = null): Set<string> {
  return new Set([...org.成员.keys()].filter((id) => 是市场成员of(org, id)));
}

/**
 * 这几位市场成员「相关」的客户（Prisma where）：负责人是他们，或创建人是他们、已经有负责人（不在公海）（11-04）。
 * 并入 = 他们创建的客户被销售合并走后、留下的那家客户的编号（E-575，visibility.ts 并入留下客户：合并单 fromCreatorId 是他们、没撤回，
 * 追到链尾、留下的不在公海）：视同「自己创建」，同样只读、同样不在公海；CustomerCreator 不改，撤回合并后名单里就没有了。
 * 停用建 = 停用（离职）直属下级的编号（T-0565，offboard-creator.ts）：他建的、没被离职交接转走的、不在公海的客户，按条件并进来（不是编号名单，没有条数上限）
 */
export function 市场相关客户(们: readonly string[], 并入: readonly string[] = [], 停用建: readonly string[] = []) {
  const 里 = { in: [...们] };
  return {
    OR: [
      { salesOwnerId: 里 },
      { AND: [{ creator: { userId: 里 } }, { pool: { is: null } }] },
      ...(并入.length ? [{ AND: [{ id: { in: [...并入] } }, { pool: { is: null } }] }] : []),
      ...停用建客户条件(停用建),
    ],
  };
}
