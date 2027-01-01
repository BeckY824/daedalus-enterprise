/**
 * AI 卡「这条记过了」之后的两件事（T-1361）：记下的那条还在不在；沟通记成了、卡点没发成的，只补发卡点。
 */
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { 看全部 } from "@/lib/team-scope";
import { 发布卡点, 读卡点默认 } from "@/lib/biz-core/blocker";
import { 沟通卡点 } from "@/lib/project-core/blocker-rules";
import { 卡点发布通知 } from "./notice-sources";
import { 记分配完, 分配走完了, type 记下的卡 } from "@/lib/biz-core/ai-card-once";
import { 建好再分 } from "@/lib/project/after-create-assign";
import { 新建后定线 } from "@/lib/enterprise/flow-line";
import type { 分配方向 } from "@/lib/biz-core/customer-region";
import type { 项目线 } from "@/lib/biz-core/assign-line";
import type { 分配方式序号 } from "@/lib/biz-core/dict";
import { 项目不在公海 } from "@/lib/project-core/pool-cond";

export const 记过删了话 = "这条记过，后来删了";
export const 记过改了话 = "这条记过，后来改动了";
export const 回款额 = (x: { currency: string; amount: number }): string => `${x.currency} ${x.amount}`;

/** 记下的那条还在（没进回收站、没被删）。只回有没有，不带内容 */
export async function 记的还在(上: 记下的卡): Promise<boolean> {
  return 看全部(async () => {
    // 回款：删了、拆过（金额变了）、转抵过都算改动了
    if (上.种类 === "回款") {
      const 笔 = await prisma.entProjectPayment.findUnique({ where: { id: 上.记录 }, select: { currency: true, amount: true, offsetAmount: true } });
      return !!笔 && 笔.offsetAmount === null && 回款额(笔) === 上.额;
    }
    // 建客户卡：项目或客户删了、并进别家、进了公海都算改动了（本来就选的放进公海不算）
    if (上.种类 === "线索") return !!(await prisma.lead.findUnique({ where: { id: 上.记录 }, select: { id: true } }));
    if (上.种类 === "项目") {
      const p = await prisma.project.findUnique({ where: { id: 上.记录 }, select: { deletedAt: true, pooledAt: true, customerId: true, customer: { select: { deletedAt: true, pool: { select: { customerId: true } } } } } });
      if (!p || p.deletedAt || p.customerId !== 上.客户 || !p.customer || p.customer.deletedAt) return false;
      return 上.分配?.i === 2 || (!p.pooledAt && !p.customer.pool);
    }
    if (上.种类 === "改档") return !!(await prisma.customer.findUnique({ where: { id: 上.客户 }, select: { id: true } }));
    // 计划卡、改期卡：记的是客户计划或项目下一步所在的项目
    if (上.种类 === "计划") return !!(await prisma.followPlan.findUnique({ where: { id: 上.记录 }, select: { id: true } })) || !!(await prisma.project.findFirst({ where: { id: 上.记录, deletedAt: null }, select: { id: true } }));
    if (上.进程) return !!(await prisma.entProjectNote.findUnique({ where: { id: 上.记录 }, select: { id: true } }));
    const 行 = await prisma.followUp.findUnique({ where: { id: 上.记录 }, select: { deletedAt: true } });
    return !!行 && !行.deletedAt;
  });
}

/** 项目还在我名下才给「打开项目」（分走了的不给） */
export async function 项目在我名下(userId: string, projectId: string): Promise<boolean> {
  return !!(await 看全部(async () => prisma.project.findFirst({ where: { id: projectId, ownerId: userId, ...项目不在公海 }, select: { id: true } })));
}

/** 客户建好了、分配没走到的：只补分配。回补充的一句话；不用补回空串 */
export async function 补分配(me: Parameters<typeof 建好再分>[0], key: string, 上: 记下的卡): Promise<string> {
  const 分 = 上.分配;
  if (!分) return "";
  try {
    if (await 分配走完了(me.id, key)) return "";
    // 已经分走、进了待分配 / 定时、进了公海的：分过了，不再动
    const p = await 看全部(async () => prisma.project.findFirst({ where: { id: 上.记录, ownerId: me.id, awaitAssignAt: null, scheduledAssignAt: null, ...项目不在公海 }, select: { id: true } }));
    let 话 = "";
    if (p) {
      await 新建后定线(上.记录, me.id);
      const r = await 建好再分(me, { i: 分.i as 分配方式序号, 名: 分.名 }, 上.记录, 分.项目名, 分.业务线 as 项目线 | null, 分.定时 ? { at: new Date(分.定时.at), 接手人: 分.定时.接手人 } : null, 分.方向 as 分配方向 | undefined);
      话 = r?.提示 ?? "";
    }
    await 记分配完(me.id, key);
    return 话;
  } catch {
    return "分配没做成，再点一次只补分配";
  }
}

type 卡点料 = { 卡点类型: string; 影响等级?: string; 阻碍原因?: string[] };

/** 这条沟通上还没有卡点就发一个（权限在 发布卡点 里判）。回补充的一句话；本来就有回空串 */
export async function 补发卡点(me: Parameters<typeof 发布卡点>[0] & { name: string }, 上: 记下的卡, 卡: 卡点料): Promise<string> {
  try {
    if (await 看全部(async () => prisma.entBlocker.findFirst({ where: { followUpId: 上.记录 }, select: { id: true } }))) return "";
    const 要发 = 沟通卡点({ type: 卡.卡点类型, impact: 卡.影响等级 || undefined, reasons: 卡.阻碍原因 ?? [] }, await 读卡点默认());
    if (!要发) return "";
    if ("error" in 要发) return `卡点没发出去：${要发.error}`;
    const b = await 发布卡点(me, 上.记录, 要发);
    if (!b.ok) return `卡点没发出去：${b.error}`;
    if (!b.code) return "";
    await recordAudit({ user: me, action: "create", entity: "EntBlocker", entityId: b.projectId ?? 上.项目 ?? "", summary: `记沟通时发布卡点 ${b.code}` });
    await 卡点发布通知(me, b.code);
    return `卡点 ${b.code} 已发布`;
  } catch {
    return "卡点没发出去，请到项目页发";
  }
}
