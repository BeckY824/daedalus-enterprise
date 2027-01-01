/**
 * 市场成员「相关」客户的查询条件（纯函数）。原在 biz-core/market.ts，那里照旧转出
 */
import { 停用建客户条件 } from "@/lib/offboard-creator";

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
