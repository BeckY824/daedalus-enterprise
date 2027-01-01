/** 配好比例（T-0689）/ 公式（T-0699）的那一刻，把这个人名下还没固定的订单补固定。在保存的同一写事务里调；能不能固定只看传进来的 固定（= commission-db.ts 固定实际提成） */
import { 记操作 } from "@/lib/pack-write/notice";
import type { Prisma } from "@/generated/prisma"; import { 事务里读 } from "@/lib/pack-read";
import { 项目不在公海 } from "@/lib/project-core/pool-cond";
import { 补固定动作 } from "@/lib/project-core/settle-words";
import type { 包库型 } from "@/lib/pack-db";

export type 补固定条 = { userId: string; projectId: string; 合计: number };

/** 他名下、订单阶段、没删、不在公海、还没固定的项目；保存前算「会固定几个」也用它 */
export const 待固定的项目 = (db: Pick<包库型<"财务">, "project">, userId: string, 另: Prisma.ProjectWhereInput = {}): Promise<{ id: string; name: string }[]> => 事务里读("财务", "项目", db).project.findMany({
  where: { ownerId: userId, phase: "订单", deletedAt: null, ...项目不在公海, OR: [{ entCommission: { is: null } }, { entCommission: { is: { fixedAt: null } } }], AND: [另] },
  select: { id: true, name: true },
  orderBy: { id: "asc" },
});

/** 另 = 只补其中几单。每固定一个项目留一条操作记录（action = 补固定动作，同事务）；已固定的 固定 一开头就返回，一分不动 */
export async function 补固定名下(
  tx: 包库型<"财务">, me: { id: string; name?: string }, userId: string,
  固定: (tx: 包库型<"财务">, projectId: string) => Promise<boolean>,
  说: (项目名: string, 钱: string, 固定比例: number | null) => { summary: string; detail: Record<string, unknown> },
  另?: Prisma.ProjectWhereInput,
): Promise<补固定条[]> {
  const 出: 补固定条[] = [];
  for (const p of await 待固定的项目(tx, userId, 另)) {
    if (!(await 固定(tx, p.id))) continue;
    const c = await tx.entCommission.findUnique({ where: { projectId: p.id }, select: { fixedAt: true, fixedDeal: true, fixedTotal: true, fixedRateAmount: true, fixedCurrency: true } });
    if (!c?.fixedAt || c.fixedTotal == null) continue;
    const { summary, detail } = 说(p.name, `${c.fixedTotal}${c.fixedCurrency ? ` ${c.fixedCurrency}` : ""}`, c.fixedRateAmount);
    await 记操作("财务", tx, {
        userId: me.id, userName: me.name ?? "", action: 补固定动作, entity: "Project", entityId: p.id, at: c.fixedAt, summary,
        detail: JSON.stringify({ 负责人: userId, ...detail, 成交金额: c.fixedDeal, 合计: c.fixedTotal, 币种: c.fixedCurrency, ...("触发" in detail ? { 改动的人: me.id } : { 配比例的人: me.id }) }),
      });
    出.push({ userId, projectId: p.id, 合计: c.fixedTotal });
  }
  return 出;
}
