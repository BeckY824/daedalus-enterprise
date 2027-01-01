/** 建项目前的两处查：跟进节点、同名项目（从 customers/[id]/project-actions.ts 抽出） */
import { 显示节点名 } from "@/lib/project-core/after-sale";
import type { Prisma } from "@/generated/prisma";
import { type 向导跟进 } from "@/lib/project/wizard";
import { 企业版字典, 节点序号 } from "@/lib/project-core/nodes";
import { 有效线索节点, 建档不能过线索验证 } from "@/lib/biz-core/stage-gates";

/** 跟进节点（和 规整向导 企业版那段同一套口径；11-05 去掉明确回复） */
export function 认节点和回复(f: 向导跟进): { 节点: string } | { error: string } {
  const 节点 = typeof f?.节点 === "string" ? f.节点.trim() : "";
  if (!企业版字典.节点们.线索.includes(节点)) return { error: "请选当前进程（线索阶段的哪一步）" };
  if (节点序号({ phase: "线索", node: 节点 }, 企业版字典) > 节点序号({ phase: "线索", node: 有效线索节点 }, 企业版字典)) return { error: 建档不能过线索验证 };
  return { 节点 };
}

/** T-1214：同名、还没结束的项目（只认我看得到的）；回那句提示，没有 = null */
export type 同名项目信息 = { id: string; 我建的: boolean; 建了毫秒: number };
export class 有同名项目 extends Error {
  constructor(话: string, readonly 同名: 同名项目信息) { super(话); }
}
export async function 查同名项目(tx: Prisma.TransactionClient, meId: string, customerId: string, 名: string, /** 领取并保存：事务里是放开读的，只认随客户归到我名下的 */ 只我的?: boolean): Promise<有同名项目 | null> {
  const 同 = (await tx.project.findMany({ where: { customerId, result: null, deletedAt: null, ...(只我的 ? { ownerId: meId } : {}) }, select: { id: true, name: true, ownerId: true, creatorId: true, createdAt: true, phase: true, node: true }, orderBy: { createdAt: "desc" } }))
    .find((x) => x.name.trim().toLowerCase() === 名.trim().toLowerCase());
  if (!同) return null;
  const 人 = await tx.user.findUnique({ where: { id: 同.ownerId }, select: { name: true } });
  return new 有同名项目(`已有同名项目：${同.name}（${人?.name ?? "同事"}负责，${同.phase} · ${显示节点名(同.node, false)}）。还要建就再点一次`, { id: 同.id, 我建的: 同.creatorId === meId, 建了毫秒: Date.now() - 同.createdAt.getTime() });
}
