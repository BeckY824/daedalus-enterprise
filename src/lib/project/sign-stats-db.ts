/**
 * 签约业绩按人取数（企业版，T-1487）：算签约那天的负责人（sign-owner.ts），转走了、看的人已经没有查看权的也照数。
 * 可见范围会把转走的项目收掉，所以按人数个数走不收范围的连接；「人」必须是服务端算好的那一圈。只许拿来数，不许把项目名、客户名给出去。
 */
import { prisma, defaultClient } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { 有规矩 } from "@/lib/house-rules";
import { 企业版范围 } from "@/lib/biz-core/visibility";
import { 读组织 } from "@/lib/biz-core/org";
import { 分段查 } from "@/lib/sql-chunk";
import { 复盘负责人of } from "@/lib/biz-core/board-member";
import { 项目不在公海 } from "@/lib/project-core/pool-cond";
import { 签约归谁条件, 签约记着是 } from "@/lib/project-core/sign-owner";
import { 项目订单落段 } from "@/lib/project-core/sign-date";

type 人们 = string | readonly string[];
const 列 = (人: 人们): readonly string[] => (typeof 人 === "string" ? [人] : 人);

/** 名单和卡：签约算这些人的 */
export const 签约圈 = (人: 人们): Prisma.ProjectWhereInput => 签约归谁条件(列(人));

/** 数据页按人：记了签约负责人的进公海也算；没记的旧单照旧，公海里的不算在谁头上 */
export const 签约算这些人的 = (人: 人们): Prisma.ProjectWhereInput => ({
  AND: [签约圈(人), { OR: [{ signOwnerId: { not: null } }, 项目不在公海] }],
});

/** 按人数签约用的连接和它要补的条件（不收范围的连接不会自动去掉已删的） */
export function 签约取数(按人: boolean): { 库: typeof prisma; 没删: Prisma.ProjectWhereInput } {
  return 按人 && 有规矩("看板") ? { 库: defaultClient, 没删: { deletedAt: null } } : { 库: prisma, 没删: {} };
}

/** 本月赢单名单里：签约算这些人的、已转给同事、看的人看不到的单数（只给数） */
export async function 看不到的签约单数(人: 人们, 段: Prisma.DateTimeFilter, 另加: Prisma.ProjectWhereInput[] = []): Promise<number> {
  if (!有规矩("看板")) return 0;
  const where: Prisma.ProjectWhereInput = { AND: [项目订单落段(段), 签约记着是(列(人)), 项目不在公海, { deletedAt: null }, ...另加] };
  const [全, 看得到] = await Promise.all([defaultClient.project.count({ where }), prisma.project.count({ where })]);
  return Math.max(0, 全 - 看得到);
}

/** 问数时哪些人的签约可以照数（含看不到的单）：和数据页「能看谁」同一份名单（本人、下级，含虚线和停用前归 TA 管的）；问的是别人、或本来就不限定范围的，一个都没有 */
export async function 可以照数的人(指定?: readonly string[] | null): Promise<string[]> {
  if (!有规矩("看板")) return [];
  const 范围 = await 企业版范围(defaultClient);
  if (!范围) return [];
  // 数据页不限人的（兼教练看全部）不跟着放开，只按本人和下级
  const 们 = (范围.本人 ? 复盘负责人of(await 读组织(), 范围.本人) : null) ?? [范围.我 ?? []].flat();
  return 指定 ? 们.filter((id) => 指定.includes(id)) : [...们];
}

/** 问数没点名是谁时的那一圈（本人和下级），和数据页默认的一样；数据页不限人的（管理、兼教练）回 null，不收 */
export async function 签约默认圈(): Promise<ReadonlySet<string> | null> {
  const 范围 = await 企业版范围(defaultClient);
  const 圈 = 范围?.本人 ? 复盘负责人of(await 读组织(), 范围.本人) : null;
  return 圈 && new Set(圈);
}

/** 这批项目里看的人看不到的（库里的可见范围，加上这次问数另挡掉的） */
export async function 其中看不到的(ids: readonly string[], 挡?: Prisma.ProjectWhereInput): Promise<Set<string>> {
  const 见 = await 分段查([...new Set(ids)], (段) => prisma.project.findMany({ where: { AND: [{ id: { in: 段 } }, ...(挡 ? [挡] : [])] }, select: { id: true } }));
  const 有 = new Set(见.map((p) => p.id));
  return new Set(ids.filter((id) => !有.has(id)));
}

/** 按渠道 / 来源拆时，看不到的单并成这一行：渠道本身也算明细 */
export const 已转行键 = "__handed__";
export const 已转行名 = "已转给同事的单";

export const 看不到的签约话 = (n: number): string => `另有 ${n} 单已转给同事，您看不到明细`;
