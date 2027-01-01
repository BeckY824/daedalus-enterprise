/** 项目换了负责人，卡点认领行和待选的重复咨询待办跟着走（单个项目和整批） */
import type { Prisma } from "@/generated/prisma";
import { 重复待办随项目换人 } from "@/lib/biz-core/repeat-todo-owner";
import { 看全部 } from "@/lib/team-scope";
import { 挪认领, 公海领走接手理由 } from "@/lib/biz-core/blocker-owner";
import { 分片 } from "@/lib/sql-chunk";

/**
 * B5：项目换了人，原来那位在这个项目卡点上没完成的认领行由接手的人接过去（挪认领：合并、已解决不动、每条记一行 takeover）。
 * 接线：记转让（公海领取 / 分配公海项目 / 线索分项目 / 改项目换负责人 / 客户转让撤销还项目）、转项目（客户整体转让带着走）、
 * 领客户带走公海项目、移出组员（被移出的人 → 项目负责人）。放回公海不调：没解决的卡点在公海期间原样留着，
 * 不公开（只按 只看自己 的规矩给相关的人看；历史负责人回避开着时他也看不到，见 看得到卡点 的回避人）。
 * 离职交接不走这里（交接卡点 有自己的去向规则）
 */
export async function 卡点随项目换人(
  tx: Prisma.TransactionClient, projectId: string, 原负责人: string, 新负责人: string, 操作人: string = 新负责人, 理由: string = 公海领走接手理由,
): Promise<number> {
  if (!原负责人 || !新负责人) return 0;
  return 看全部(async () => { await 重复待办随项目换人(tx, projectId, 新负责人); return 挪认领(tx, { projectId }, 原负责人, 新负责人, 操作人, "takeover", 理由); });
}

/**
 * 卡点随项目换人 的整批版：每个项目上一位的认领行给新负责人，结果同逐个调 卡点随项目换人。
 * 按原负责人分组、一组一段（400 个项目）一次查认领行，不再每个项目各查一次；只有一个项目时走原来那一句
 */
export async function 卡点随项目们换人(tx: Prisma.TransactionClient, 们: readonly { id: string; 原: string }[], 新: string, 操作人: string, 理由: string): Promise<void> {
  if (!新) return;
  if (们.length <= 1) { for (const p of 们) await 卡点随项目换人(tx, p.id, p.原, 新, 操作人, 理由); return; }
  const 按人 = new Map<string, string[]>();
  for (const p of 们) 按人.set(p.原, [...(按人.get(p.原) ?? []), p.id]);
  for (const [原, ids] of 按人) for (const 段 of 分片(ids, 400)) await 看全部(async () => { await 重复待办随项目换人(tx, { in: 段 }, 新); await 挪认领(tx, { projectId: { in: 段 } }, 原, 新, 操作人, "takeover", 理由); });
}
