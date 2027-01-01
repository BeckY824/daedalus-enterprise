/**
 * 撤销 / 撤回一次客户转让时，作废这次转让记下的异议（口径 A8；T-0767 按换负责人记录 id 认，T-0775 再认项目还在不在）。
 * 随转的项目之后换到了别的客户：撤转让不还它（carry-over-db.ts 还项目 只还这几位客户名下的），它的异议也就不作废。
 * 认的是项目现在在谁名下，不认异议行上的 customerId：客户转过来又并进别家时，异议行还记着被并那家；T-0767 之前换的客户，异议也没跟着走。
 * 要在撤转让的同一笔事务里调。返回作废前是「待裁定」的那几行（提交后发通知用）
 */
import type { EntTransferObjection, Prisma } from "@/generated/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段写, 分段查 } from "@/lib/sql-chunk";
import { 看已删 } from "@/lib/biz-core/soft-delete-core";
import { 异议已撤销, 异议可提, 异议待裁定 } from "@/lib/biz-core/objection-core";

export async function 作废转让异议(
  tx: Pick<Prisma.TransactionClient, "entTransferObjection" | "project">,
  转让: { 记录们: readonly string[]; 客户们: readonly string[]; 发起人: string; 接手方: string }, 说明: string,
): Promise<EntTransferObjection[]> {
  return 看已删(() => 看全部(async () => {
    const 行们 = await 分段查(转让.记录们, (段) => tx.entTransferObjection.findMany({ where: { ownerLogId: { in: 段 }, operatorUserId: 转让.发起人, toOwnerId: 转让.接手方, status: { in: [异议可提, 异议待裁定] } } }));
    const 客户们 = new Set(转让.客户们);
    const 项目ids = [...new Set(行们.flatMap((r) => (r.projectId ? [r.projectId] : [])))];
    const 换走了 = new Set((await 分段查(项目ids, (段) => tx.project.findMany({ where: { id: { in: 段 } }, select: { id: true, customerId: true } }))).filter((p) => !客户们.has(p.customerId)).map((p) => p.id));
    const 作废 = 行们.filter((r) => !r.projectId || !换走了.has(r.projectId));
    await 分段写(作废.map((r) => r.id), (段) => tx.entTransferObjection.updateMany({ where: { id: { in: 段 } }, data: { status: 异议已撤销, judgeNote: 说明 } }));
    return 作废.filter((r) => r.status === 异议待裁定);
  }));
}
