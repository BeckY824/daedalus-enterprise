import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 客户显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 公海名打码 } from "@/lib/pool-phone-mask";

/** 交接里的客户名，最多列 3 个：「：甲、乙、丙 等 5 位」；查不到就空 */
export async function 交接客户名(ids: readonly string[]): Promise<string> {
  if (!ids.length) return "";
  const 名们 = (await 看全部(() => prisma.customer.findMany({ where: { id: { in: ids.slice(0, 3) } }, select: { ...显名列, pool: { select: { customerId: true } } } }))).map((c) => 公海名打码(客户显名(c), !!c.pool));
  if (!名们.length) return "";
  return `：${名们.join("、")}${ids.length > 名们.length ? ` 等 ${ids.length} 位` : ""}`;
}
