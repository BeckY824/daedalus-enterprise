/**
 * 新项目第一个节点要读的库那一半（M-节点-12 ①，Even E-789 四）：隐藏潜客培育开着时，市场「暂不分配 / 待分配」的新项目停在线索验证、
 * 不进潜客培育；分给销售时再由销售开始线索验证四步（待分配占位的人本来就不能初判，lead-verify.ts 待分配占位）。
 *
 * 各建项目入口都走 新项目起点（建的时候就知道分配方式的：补潜客培育、建档向导、客户页新建项目、线索转化、重复咨询、导入），
 * 建好以后才标待分配的（自动分配没分出去、业务线暂不分配、指定时间）走 待分配停线索验证。开关关着一律照旧（返回 第一个节点、什么都不写）。
 * 仅记录用来源的项目不算在推，一律不动（停在潜客培育）。
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 企业版 } from "@/lib/enterprise/switch";
import { 分配方式叫法 } from "@/lib/enterprise/dict";
import { 看全部 } from "@/lib/team-scope";
import { 生效组织规则 } from "./org-rules-store";
import { 第一个节点, 新项目第一个节点 } from "./nodes";
import { 批量改项目节点 } from "./node-write";
import { 仅记录用来源 } from "./system-created";

export const 待分配停验证理由 = "隐藏潜客培育，待分配的新项目停在线索验证";

export async function 隐藏潜客培育开着(): Promise<boolean> {
  return 企业版() && (await 生效组织规则()).阶段.隐藏潜客培育 === true;
}

/** 建的时候就知道分配方式的入口：原来落在 第一个节点 的，开关开着且分配方式是「暂不分配」就落线索验证。选项.原节点 = 调用方原本要落的节点（用户在向导里手选的节点不是第一个节点就不改） */
export async function 新项目起点(
  分配方式: string | null | undefined, 选项: { 仅记录用?: boolean; 原节点?: string; db?: Prisma.TransactionClient } = {},
): Promise<{ phase: "线索"; node: string }> {
  const 原 = 选项.原节点 ?? 第一个节点.node;
  const 默认 = { phase: "线索" as const, node: 原 };
  if (原 !== 第一个节点.node || 选项.仅记录用 || !分配方式 || !(await 隐藏潜客培育开着())) return 默认;
  const 暂不 = 分配方式 === (await 分配方式叫法(3, 选项.db));
  const 落 = 新项目第一个节点(true, 暂不);
  return { phase: "线索", node: 落.node };
}

/**
 * 建好之后才标「待分配」的新项目（自动分配没分出去 / 业务线暂不分配 / 指定时间）：开关开着、还停在潜客培育的挪到线索验证，记一行节点变更。
 * 只在新建流程里调（建好再分），不碰已经有历史的项目；仅记录用的不动。返回挪没挪
 */
export async function 待分配停线索验证(projectId: string, 操作人: string): Promise<boolean> {
  if (!(await 隐藏潜客培育开着())) return false;
  return 看全部(() => prisma.$transaction(async (tx) => {
    const p = await tx.project.findFirst({
      where: { id: projectId, phase: 第一个节点.phase, node: 第一个节点.node, result: null, pooledAt: null, awaitAssignAt: { not: null }, OR: [{ source: null }, { source: { not: 仅记录用来源 } }] },
      select: { id: true },
    });
    if (!p) return false;
    await 批量改项目节点(tx, { ids: [p.id], 从: { phase: 第一个节点.phase, node: 第一个节点.node }, 到节点: 新项目第一个节点(true, true).node, 操作人, reason: 待分配停验证理由 });
    return true;
  }));
}
