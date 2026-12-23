/**
 * 整位客户退回公海前的线索判断（T-0853）：数哪些线索会跟着进公海、把判断记到它们身上、撤销时撤掉。
 *   - 「线索」= 会跟着客户进线索公海的那批项目（pool-link.ts 客户名下在推项目进公海 同一套条件）里停在线索阶段的；商机不问
 *   - 只留痕（EntLeadVerifyLog 一行），节点、培育计划都不动：客户进公海时下一步和培育计划本来就清掉
 */
import type { Prisma } from "@/generated/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 在推项目条件 } from "@/lib/project/active";
import { 退回判断存, 退回判断步, type 退回判断 } from "./return-judge-core";

/** 这几位客户退回时会一起进公海的线索有几条（事务里调就以那一刻为准） */
export async function 数一起退的线索(db: Pick<Prisma.TransactionClient, "project">, 们: { id: string; salesOwnerId: string }[]): Promise<number> {
  const 主 = new Map(们.map((c) => [c.id, c.salesOwnerId]));
  const 行 = await 分段查([...主.keys()], (段) => 看全部(() => db.project.findMany({ where: { customerId: { in: 段 }, ...在推项目条件, phase: "线索" }, select: { customerId: true, ownerId: true } })));
  return 行.filter((p) => p.ownerId && p.ownerId === 主.get(p.customerId)).length;
}

/** 判断记到这批刚进公海的项目里停在线索阶段的那些上（同一笔事务、同一个时刻，撤销按时刻认） */
export async function 记退回判断(tx: Pick<Prisma.TransactionClient, "project" | "entLeadVerifyLog">, 项目ids: string[], 判: 退回判断, 操作人: string, 现在: Date): Promise<void> {
  const 线索 = await 分段查(项目ids, (段) => 看全部(() => tx.project.findMany({ where: { id: { in: 段 }, phase: "线索" }, select: { id: true } })));
  if (线索.length) await tx.entLeadVerifyLog.createMany({ data: 线索.map((p) => ({ projectId: p.id, step: 退回判断步, verdict: 退回判断存(判), userId: 操作人, at: 现在 })) });
}

/** 撤销放进公海：那一下记的判断一起撤掉（同一个时刻、同一个人），别的验证记录不动 */
export async function 撤退回判断(tx: Pick<Prisma.TransactionClient, "entLeadVerifyLog">, projectId: string, 操作人: string, 那一刻: Date): Promise<void> {
  await tx.entLeadVerifyLog.deleteMany({ where: { projectId, step: 退回判断步, userId: 操作人, at: 那一刻 } });
}
