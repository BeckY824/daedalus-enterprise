/** 项目合并前数一数两边挂着哪些钱的记录（lib/enterprise/project-merge.ts 用，从那里照旧导出） */
import { 看全部 } from "@/lib/team-scope"; import { 事务里读 } from "@/lib/pack-read";
import { 有财务记录 } from "@/packs/finance/lib/board/has-records";
import type { 包库型 } from "@/lib/pack-db";

type Tx = 包库型<"财务">;

export async function 钱(db: Pick<Tx, "entProjectPayment" | "entCommission" | "entCommissionSplit" | "entProjectContract" | "entProjectInvoice" | "entProjectFeeValue" | "project">, projectId: string) {
  const [回款, 提成, 分配, 合同, 发票, 费用, 财务] = await 看全部(() => Promise.all([
    db.entProjectPayment.count({ where: { projectId } }),
    db.entCommission.count({ where: { projectId } }),
    db.entCommissionSplit.count({ where: { projectId } }),
    事务里读("财务", "金额", db).entProjectContract.count({ where: { projectId } }),
    db.entProjectInvoice.count({ where: { projectId } }), db.entProjectFeeValue.count({ where: { projectId, amount: { not: null } } }), // 后一个：自定义费用（1217A-187），填过金额的算
    事务里读("财务", "项目", db).project.count({ where: { id: projectId, ...有财务记录 } }),
  ]));
  // 没有财务记录就不带这个键，返回的样子和改前一样；有就带上（不看开关：录过就是录过，合并会连带删掉）
  return { 回款, 提成: 提成 + 分配, 合同, 发票, 费用, ...(财务 ? { 财务 } : {}) };
}
