/** 从 lib/project/lead-verify-guard 拆出来、企业版也要用的那几个：只靠底层，说明见原文件 */
import type { Prisma } from "@/generated/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 步叫法 } from "@/lib/project-core/lead-verify-words";

export export const 等复核的 = ["市场复核", "总管理终判"] as const;

/**
 * 验证中（等复核、等销售：pending 有值）的线索不能分配、不能改负责人（X-77、M-线索-02）：复核人、终验销售跟着负责人走，改派会把在等的那一步换了人。
 * 手动 / 自动 / 批量分配（assign-actions.ts 分前看、分项目给事务里）和改项目换负责人都问它。不是企业版 null
 */
export async function 验证中不能改派(db: Pick<Prisma.TransactionClient, "entLeadVerify">, projectId: string): Promise<string | null> {
  const v = await db.entLeadVerify.findUnique({ where: { projectId }, select: { pending: true } });
  if (!v?.pending) return null;
  return `这条线索在验证中（等${步叫法[v.pending] ?? v.pending}），不能分配、不能改负责人；验证走完或先撤回验证再分`;
}

/**
 * 客户整位放进公海之前（X-77「推进和放公海都拦」，审核 11-18 P0）：名下有线索在验证中（pending 有值：等市场复核、总管理终判、销售终验 / 认领），
 * 这位不能放——放了 客户名下在推项目进公海 会把验证状态清掉（进公海清验证），复核这一步就没了。项目层放回公海早就拦（db.ts 等复核拦），客户层补上。
 * 回 客户 id → 拦的那句（说清在等什么、下一步做什么）。看全部：同事负责的也算。在公海里、回收站里的项目不算。不是企业版空
 */
export async function 客户验证中不能放公海(db: Pick<Prisma.TransactionClient, "entLeadVerify">, customerIds: string[]): Promise<Map<string, string>> {
  const 出 = new Map<string, string>();
  if (!customerIds.length) return 出;
  const 行 = await 分段查(customerIds, (段) => 看全部(() => db.entLeadVerify.findMany({ where: { pending: { not: null }, project: { customerId: { in: 段 }, pooledAt: null, deletedAt: null } },
    select: { pending: true, project: { select: { name: true, customerId: true } } },
  })));
  for (const v of 行) {
    if (出.has(v.project.customerId) || !v.pending) continue;
    const 等复核 = (等复核的 as readonly string[]).includes(v.pending);
    出.set(v.project.customerId, 等复核
      ? `这位客户有线索「${v.project.name}」在等${步叫法[v.pending] ?? v.pending}，${v.pending === "市场复核" ? "复核" : "确认"}完再放公海`
      : `这位客户有线索「${v.project.name}」复核有结果了（等${步叫法[v.pending] ?? v.pending}），先在项目详情「线索验证」里处理完再放公海`);
  }
  return 出;
}

/** 进公海清掉旧验证状态时留的那行痕的步骤名（EntLeadVerifyLog.step） */
export const 进公海清验证步 = "进公海清验证";

/**
 * 线索进公海时清掉旧验证状态（X-78 → M-线索-02，9f）：删掉验证状态那一行（= 回到暂未判定、不在等），
 * 领走的人从头验证，旧的判定、等哪步不跟着复现；有过状态的留一行痕「进公海清验证」，以前的痕都留着。
 * 放回、超时回收、客户整体进公海连带、离职放进公海四处同一笔事务里调（和 进公海清组员 并排）。不是企业版不动
 */
export async function 进公海清验证(tx: Pick<Prisma.TransactionClient, "entLeadVerify" | "entLeadVerifyLog">, projectIds: string[], 操作人: string): Promise<void> {
  if (!projectIds.length) return;
  for (let i = 0; i < projectIds.length; i += 500) {
    const 这批 = projectIds.slice(i, i + 500);
    const 有 = await 看全部(() => tx.entLeadVerify.findMany({ where: { projectId: { in: 这批 } }, select: { projectId: true, verdict: true, pending: true } }));
    if (!有.length) continue;
    await tx.entLeadVerifyLog.createMany({ data: 有.map((v) => ({ projectId: v.projectId, step: 进公海清验证步, verdict: v.verdict, note: v.pending ? `清之前等${v.pending}` : null, userId: 操作人 })) });
    await 看全部(() => tx.entLeadVerify.deleteMany({ where: { projectId: { in: 有.map((v) => v.projectId) } } }));
  }
}
