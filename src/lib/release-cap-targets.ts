/**
 * 放回公海审批的批量日志，明细里是申请号；按客户可查要的是客户 id（1213A-B3 审后修）。
 * 申请放回的是客户 = 取 targetId；放回的是项目 = 取项目所属的客户。只读。
 */
import { 分段查 } from "@/lib/sql-chunk";
import type { Prisma } from "@/generated/prisma";

/** 项目们所属的客户 id（去重、去空）。线索公海的批量日志对象是项目，同时把所属客户记进清单，按客户查才查得到 */
export async function 项目们的客户ids(db: Pick<Prisma.TransactionClient, "project">, 项目ids: readonly string[]): Promise<string[]> {
  if (!项目ids.length) return [];
  const 项目们 = await 分段查(项目ids, (段) => db.project.findMany({ where: { id: { in: 段 } }, select: { customerId: true } }));
  return [...new Set(项目们.map((p) => p.customerId).filter((c): c is string => !!c))];
}

export async function 申请们的客户ids(
  db: Pick<Prisma.TransactionClient, "project">, rows: readonly { kind: string; targetId: string }[],
): Promise<string[]> {
  const 客户 = new Set<string>();
  const 项目ids: string[] = [];
  for (const r of rows) {
    if (r.kind === "customer") 客户.add(r.targetId);
    else if (r.kind === "project") 项目ids.push(r.targetId);
  }
  for (const c of await 项目们的客户ids(db, 项目ids)) 客户.add(c);
  return [...客户];
}
