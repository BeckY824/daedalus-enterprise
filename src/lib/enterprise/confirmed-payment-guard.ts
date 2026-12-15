/**
 * 有已确认回款的项目 / 客户不能彻底删（金额第二刀 E-1309 第 2 题选 A、E-1310：「手动和自动都不删」，删客户连带删项目也拦）。
 * 「已确认」只看回款的确认时刻（EntProjectPayment.confirmedAt 非空），不拿结算状态凑。
 * 只拦「彻底」：移进回收站、从回收站还原都不受影响。已确认回款只有在财务管理 / 凭证开着时才会产生，所以开关一直关着的实例里这里永远查不到行 = 和以前一样。
 * 入口：回收站手动彻底删（soft-delete.ts 彻底删除）、30 天到期自动清（清过期）、不走回收站的真删客户（customers/actions.ts 搬走并删）。
 * 查的时候连回收站里的（已软删的）项目一起看，所以包在 看全部 + 看已删 里。
 */
import type { Prisma } from "@/generated/prisma";
import { 看全部 } from "../team-scope";
import { 分段查 } from "../sql-chunk";
import { 看已删 } from "./soft-delete-core";

type Tx = Prisma.TransactionClient;
export const 有已确认回款话 = "有已确认的回款，不能彻底删除";

/** 这些项目里，有已确认回款的项目 id */
export async function 有已确认回款的项目(db: Tx, projectIds: readonly string[]): Promise<Set<string>> {
  const 出 = new Set<string>();
  if (!projectIds.length) return 出;
  for (const r of await 分段查([...new Set(projectIds)], (s) => 看全部(() => 看已删(() => db.entProjectPayment.findMany({ where: { projectId: { in: s }, confirmedAt: { not: null } }, select: { projectId: true } }))))) 出.add(r.projectId);
  return 出;
}

/** 这些客户里，名下（含回收站里的）有项目带已确认回款的客户 id：删客户连带删项目，一样拦 */
export async function 有已确认回款的客户(db: Tx, customerIds: readonly string[]): Promise<Set<string>> {
  const 出 = new Set<string>();
  if (!customerIds.length) return 出;
  for (const r of await 分段查([...new Set(customerIds)], (s) => 看全部(() => 看已删(() => db.entProjectPayment.findMany({ where: { confirmedAt: { not: null }, project: { customerId: { in: s } } }, select: { project: { select: { customerId: true } } } }))))) {
    if (r.project?.customerId) 出.add(r.project.customerId);
  }
  return 出;
}
