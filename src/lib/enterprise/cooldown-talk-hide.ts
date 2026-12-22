/**
 * 原负责人 90 天回避期内，自己回看沟通时收起正文（T-0771；E-978 第 5 条、E-1542「条数照算」、P-公海-04 名单经过别人的手洗不掉）。
 * 复盘页「有效沟通」明细、「沟通」页签、X³ my_recap 都走这一个函数：只说哪几条要收，行和条数由调用处照旧给。
 * 谁在回避期认留痕（return-cooldown-db.ts，领走后还在、已排除导入入池），天数按北京自然日（pool-cooldown.ts，第 89 天收、第 90 天给），不读「冷却天数」设置：
 * 和客户页、项目页看不看得到同一把尺。
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 原负责人回避, 回避豁免 } from "@/lib/project/pool-owner";
import { 创建人算市场成员 } from "./creator-market";
import { 权限组织 } from "./org";
import type { 谁 } from "./permissions";
import { 回避期中的, 客户收回事件们, 项目收回事件们, 读冷却设置 } from "./return-cooldown-db";

export const 冷却内容不显示 = "客户或项目已放回公海或被收回，90 天内不显示内容";

export type 沟通行 = { id: string; /** 记录人 */ ownerId: string | null; customerId: string | null };

/**
 * 这一页沟通里，看的人要收起正文的那几条（沟通 id）：
 * - 他放回的客户 / 项目还在公海：那位客户 / 那个项目上的全部行，不管谁写的；
 *   别人领走后又放回公海的不收：客户页、项目页只对最近一次放进公海的人回避（X-35、X-76，poolPrevOwnerId），两边同一把尺（T-0796）；
 * - 已被别人领走，或超时转给了下一位：只收他自己写的（他可能是接手人的上级，下属写的照给）。
 * 他现在又是负责人的不收；市场成员自己建的项目只豁免项目那一层（同 team-scope.ts 创建人豁免）。
 */
export async function 冷却收起的沟通(我: 谁 | undefined, 行们: readonly 沟通行[], 现在: Date = new Date()): Promise<Set<string>> {
  const 收 = new Set<string>();
  if (!我 || !行们.length || !原负责人回避() || (await 回避豁免(我))) return 收;
  const 客户ids = [...new Set(行们.flatMap((f) => (f.customerId ? [f.customerId] : [])))];
  // 挂在哪个项目自己查、不让调用处传：带可见范围的查询里，他回避中的项目会读成「没挂项目」（my_recap 就是），刚好漏掉要收的
  const 挂 = new Map((await 看全部(() => 分段查(行们.map((f) => f.id), (段) => prisma.followUpProject.findMany({ where: { followUpId: { in: 段 } }, select: { followUpId: true, projectId: true } })))).map((x) => [x.followUpId, x.projectId]));
  const 项目ids = [...new Set(挂.values())];
  const [设置, 客户事件, 项目事件] = await Promise.all([读冷却设置(), 客户收回事件们(prisma, 客户ids), 项目收回事件们(prisma, 项目ids)]);
  const 冷客户 = 回避期中的(客户事件, 我.id, 设置, 现在), 冷项目 = 回避期中的(项目事件, 我.id, 设置, 现在);
  if (!冷客户.length && !冷项目.length) return 收;
  // 他本来就可能看不到这些客户、项目，读现状不能被可见范围挡住。项目读这一页全部的：冷客户上的行也要看项目现在是不是他负责
  const [客户们, 项目们, org] = await Promise.all([
    看全部(() => 分段查(冷客户, (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { id: true, salesOwnerId: true, poolPrevOwnerId: true, pool: { select: { customerId: true } } } }))),
    看全部(() => 分段查(项目ids, (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, ownerId: true, creatorId: true, pooledAt: true, poolPrevOwnerId: true } }))),
    权限组织(),
  ]);
  type 收法 = "全部" | "自己写的";
  const 客户收 = new Map<string, 收法>(客户们.flatMap((c): [string, 收法][] => (c.pool ? (c.poolPrevOwnerId && c.poolPrevOwnerId !== 我.id ? [] : [[c.id, "全部"]]) : c.salesOwnerId === 我.id ? [] : [[c.id, "自己写的"]])));
  const 我负责的项目 = new Set(项目们.filter((p) => !p.pooledAt && p.ownerId === 我.id).map((p) => p.id));
  const 市场成员 = 创建人算市场成员(org, 我.id), 冷项目集 = new Set(冷项目);
  const 项目收 = new Map<string, 收法>(项目们.flatMap((p): [string, 收法][] => (!冷项目集.has(p.id) || 我负责的项目.has(p.id) || (市场成员 && p.creatorId === 我.id) || (p.pooledAt && p.poolPrevOwnerId && p.poolPrevOwnerId !== 我.id) ? [] : [[p.id, p.pooledAt ? "全部" : "自己写的"]])));
  for (const f of 行们) {
    const 项 = 挂.get(f.id);
    const 客法 = f.customerId ? 客户收.get(f.customerId) : undefined;
    const 法们 = [项 ? 项目收.get(项) : undefined, 客法 === "自己写的" && 项 && 我负责的项目.has(项) ? undefined : 客法];
    if (法们.includes("全部") || (法们.includes("自己写的") && f.ownerId === 我.id)) 收.add(f.id);
  }
  return 收;
}
