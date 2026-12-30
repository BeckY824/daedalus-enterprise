/**
 * T-1752：单条客户 / 单个项目的离职交接带跨线确认。发起和接手人确认两处同一套范围和判断。
 * 原负责人在市场手里的、全部 / 平均 / 分线交接不走这里（仍按旧守卫）。
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { 看全部 } from "@/lib/team-scope";
import { 转客户范围 } from "@/lib/carry-over-batch";
import type { 组织 } from "./org-core";
import { 原负责人在市场手里 } from "./market-transfer";
import { 能发起跨线, 请上级转话 } from "./cross-line-transfer";
import { 算跨线, 对确认, 缺确认话, 线已变话, type 线确认, type 跨线范围 } from "./cross-line-confirm";

export type 单条对象 = { 客户: string } | { 项目: string };
type Db = Prisma.TransactionClient;

export async function 范围of(db: Db, 对象: 单条对象, fromId: string, toId: string): Promise<跨线范围> {
  return "项目" in 对象 ? { 项目: [对象.项目] } : 转客户范围(db, [{ id: 对象.客户, salesOwnerId: fromId }], toId, []);
}

/**
 * 发起时核。null = 不归这里管（非企业版、市场手里），调用方走旧守卫；
 * 拒 非空 = 一行都别写；放行时 确认 非空才写进单子的 lineConfirm
 */
export async function 发起核线确认(
  db: Db, org: 组织 | null, 我: string, fromId: string, toId: string, 对象: 单条对象, 确认: readonly 线确认[] | null | undefined,
): Promise<{ 拒: string } | { 拒: null; 确认: 线确认[] } | null> {
  if (!org || 原负责人在市场手里(org, fromId)) return null;
  const 位们 = await 算跨线(toId, await 范围of(db, 对象, fromId, toId), db, org);
  const 要 = 位们.filter((x) => x.需确认);
  if (要.length && !能发起跨线(org, 我, fromId) && org.离职上级?.get(fromId) !== 我 /* 离职的人不在成员里，直属上级从这份认 */) return { 拒: 请上级转话 };
  const 话 = 对确认(位们, 确认);
  if (话 === 缺确认话) return { 拒: `还有 ${要.reduce((n, x) => n + x.对象.length, 0) - (确认?.length ?? 0)} 处要选业务线，没有发起` };
  return 话 ? { 拒: 话 } : { 拒: null, 确认: [...(确认 ?? [])] };
}

/**
 * 接手人确认时按此刻的数据重算。单上没有 lineConfirm = null（旧单照旧）。
 * 交的那位 / 那个项目已不归原负责人或进了公海 = 确认为空（下面的转移照旧跳过）
 */
export async function 确认时核线确认(
  tx: Db, org: 组织 | null, h: { way: string | null; fromUserId: string; customerIds: string; projectIds: string; lineConfirm?: string | null }, toId: string,
): Promise<{ 拒: string } | { 拒: null; 确认: 线确认[] } | null> {
  if (!h.lineConfirm || !org) return null;
  let 确认: 线确认[], id: string | undefined;
  try {
    确认 = JSON.parse(h.lineConfirm) as 线确认[];
    id = (JSON.parse(h.way === "项目" ? h.projectIds : h.customerIds) as string[])[0];
  } catch { return { 拒: 线已变话 }; }
  if (!id) return { 拒: 线已变话 };
  const 还归 = h.way === "项目"
    ? await 看全部(() => tx.project.count({ where: { id, ownerId: h.fromUserId, pooledAt: null, deletedAt: null, result: null } }))
    : await 看全部(() => tx.customer.count({ where: { id, salesOwnerId: h.fromUserId, pool: { is: null }, deletedAt: null } }));
  if (!还归) return { 拒: null, 确认: [] };
  const 话 = 对确认(await 算跨线(toId, await 范围of(tx, h.way === "项目" ? { 项目: id } : { 客户: id }, h.fromUserId, toId), tx, org), 确认);
  return 话 ? { 拒: 话 } : { 拒: null, 确认 };
}

/** 单子上确认过线的项目：跟着这次交接走，不算「别线项目留下」 */
export const 确认过的项目 = (确认: readonly 线确认[] | null | undefined): string[] => (确认 ?? []).filter((x) => x.种 === "项目").map((x) => x.id);

/** 确认过线的另记一条换负责人操作记录（条线总管理撤回按它认「改过线」） */
export async function 记确认线审计(me: Parameters<typeof recordAudit>[0]["user"] & { id: string }, 交接: string, 从: string, 改线: readonly 线确认[]): Promise<void> {
  await recordAudit({
    user: me, action: "assign", entity: "Customer", targets: { ids: await 确认线客户(改线) },
    summary: `确认接手「${从}」的离职交接时确认业务线 ${改线.length} 处`,
    detail: { 交接, salesOwnerId: me.id, 改线: 改线.map((x) => ({ 种: x.种, id: x.id, 原线: x.原线, 新线: x.新线 })), 确认人: me.id },
  });
}

/** 上面那条记录用：涉及的客户 id（项目归到它的客户） */
async function 确认线客户(确认: readonly 线确认[], db: Pick<typeof prisma, "project"> = prisma): Promise<string[]> {
  const 项目 = 确认过的项目(确认);
  const 归 = 项目.length ? await 看全部(() => db.project.findMany({ where: { id: { in: 项目 } }, select: { customerId: true } })) : [];
  return [...new Set([...确认.filter((x) => x.种 === "客户").map((x) => x.id), ...归.map((p) => p.customerId)])];
}
