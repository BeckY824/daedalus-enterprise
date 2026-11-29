/**
 * 项目节点 / 结局的写入收口（2C 第 1 批，2026-11-29）：写 Project.phase / node / result 的地方，联动（提成、撤培育计划、作废补位、节点变更留痕、客户状态）
 * 都在这一个函数里按固定顺序做，不再各入口自己抄一份。校验（权限、必填、推进关）不在这里，留在调用方（改节点、按必填推进详）。
 * 守卫：tests/project-node-write-guard.test.ts——别处直接写 node / result / phase 的，除白名单外一律红。
 *
 * 固定顺序（和原来改节点一致）：写项目 → 提成（只在换阶段）→ 撤培育计划（读旧位置）→ 作废补位 → 留痕 → 客户状态重算（可选，最后一步，读到的是写完的新状态）。
 * 只收 tx，不自己开事务。
 */
import type { Prisma } from "@/generated/prisma";
import { 企业版 } from "@/lib/enterprise/switch";
import { 作废补位 } from "@/lib/enterprise/invalid-makeup";
import { 跟着项目重算 } from "@/lib/enterprise/cust-status-auto-db";
import { 节点变了的提成 } from "./commission-db";
import { 在潜客培育, 离开了潜客培育, 撤培育计划 } from "./nurture-plan";

type 落点 = { phase: string; node: string; result: string | null };

export type 改项目节点入参 = {
  projectId: string;
  /** 改之前在哪（已按本套名对好） */
  从: 落点;
  到: 落点;
  /** 撤培育计划、留痕的操作人 */
  操作人: { id: string };
  /** 除 phase / node 之外一起写进项目的列（result、异常类别、closedAt、下一步清 / 换……）；由调用方按自己的规矩给 */
  另写: Prisma.ProjectUncheckedUpdateInput;
  留痕: { userId: string; categoryId?: string | null; reason?: string | null };
  /** 给了就在留痕之后重算这几位客户的状态（开 = 客户状态自动开关）；不给 = 调用方自己补 */
  状态重算?: { 开: boolean; 客户ids: Iterable<string | null | undefined> };
};

/** 返回撤了几条自动培育计划 */
export async function 改项目节点(tx: Prisma.TransactionClient, 入: 改项目节点入参): Promise<number> {
  const { projectId, 从, 到, 另写, 留痕 } = 入;
  await tx.project.update({ where: { id: projectId }, data: { phase: 到.phase, node: 到.node, ...另写 } });
  // 企业版提成：进订单（赢单）固定实际提成（lib/project/commission-db.ts）
  await 节点变了的提成(tx, projectId, 从.phase, 到.phase);
  // 项目离开潜客培育：判 MQL 不合格时系统自动建、还没完成的培育计划一起撤（E-396）
  // 在潜客培育上终止进程（落线索流失等结局，节点不动）也算：项目不会再培育了（E-396 客户口径）。撤销条 / 撤销不恢复计划
  let 撤了 = 0;
  if (企业版() && (离开了潜客培育(从.node, 到.node) || (!!到.result && 从.result !== 到.result && 在潜客培育(到.node)))) 撤了 = await 撤培育计划(tx, 入.操作人, projectId);
  // 判无效的线索被恢复（线索流失 → 回到进行中）：判无效时记的待补没用掉的作废（invalid-makeup.ts，11-20），已用掉的不回收
  if (企业版() && 从.result === "线索流失" && 到.result !== "线索流失") await 作废补位(tx, projectId);
  await tx.projectNodeLog.create({
    data: {
      projectId, userId: 留痕.userId,
      fromPhase: 从.phase, fromNode: 从.node, fromResult: 从.result,
      toPhase: 到.phase, toNode: 到.node, toResult: 到.result,
      ...(留痕.categoryId !== undefined ? { categoryId: 留痕.categoryId } : {}),
      ...(留痕.reason !== undefined ? { reason: 留痕.reason } : {}),
    },
  });
  if (入.状态重算) await 跟着项目重算(tx, 入.状态重算.开, 入.状态重算.客户ids);
  return 撤了;
}
