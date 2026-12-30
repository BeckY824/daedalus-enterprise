/** 项目丢单 / 取消时，等财务审的合同变更自动撤回（T-1395）；丢单时待开的开票申请同样（T-1411）。改项目节点里调：事务里，只用 tx；通知只发站内 */
import type { Prisma } from "@/generated/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 读组织于 } from "@/lib/enterprise/org";
import { 能办, 指定人们 } from "@/lib/enterprise/finance-people";
import { 通知文字打码 } from "@/lib/enterprise/notice-mask";
import { 财务板块开着 } from "@/lib/project/finance-board/switch";
import { 财务收件于 } from "@/packs/finance/lib/board/finance-send";
import { 打得开的 } from "@/lib/project/finance-board/visible";
import { 丢了 } from "@/packs/finance/lib/board/change-guard";
import { 已取消项目 } from "@/packs/finance/lib/board/refund-new";
import { 变更状态们 } from "@/lib/project/finance-board/states";
import { 财务名单们 } from "@/packs/finance/lib/finance-required-db";

/** 提的人、现任负责人里还打得开这个项目的：换过负责人的单，原来那位不再收 */
async function 还能看的(tx: Prisma.TransactionClient, org: Awaited<ReturnType<typeof 读组织于>>, projectId: string, ids: (string | null)[]): Promise<string[]> {
  const 人们 = await 分段查(ids.filter((x): x is string => !!x), (段) => tx.user.findMany({ where: { id: { in: 段 } }, select: { id: true, role: true } }));
  return (await 打得开的(org, 人们, projectId, tx)).map((u) => u.id);
}

export async function 丢单撤变更(tx: Prisma.TransactionClient, projectId: string, byId: string, 现在: Date = new Date()): Promise<void> {
  if (!财务板块开着()) return;
  await 看全部(async () => {
    const p = await tx.project.findUnique({ where: { id: projectId }, select: { name: true, result: true, exceptionCategoryId: true, ownerId: true } });
    if (!p || !(丢了(p) || 已取消项目(p))) return;
    const 们 = await tx.entContractChange.findMany({ where: { projectId, status: { in: [变更状态们[0], 变更状态们[2]] } }, select: { id: true, status: true, byUserId: true } });
    if (!们.length) return;
    const org = await 读组织于(tx);
    const 财 = await 财务收件于(tx, org, 指定人们("财务", org).filter((id) => 能办("财务", { id, role: "" }, org)), projectId, 现在);
    const 话 = `项目「${p.name}」${丢了(p) ? "丢单" : "取消"}了，等审的合同变更已自动撤回`;
    const 人 = await tx.user.findUnique({ where: { id: byId }, select: { name: true } });
    for (const c of 们) {
      if ((await tx.entContractChange.updateMany({ where: { id: c.id, status: c.status }, data: { status: "已撤回", withdrawnById: byId, withdrawnAt: 现在 } })).count !== 1) continue;
      await tx.entNotice.updateMany({ where: { dedupeKey: { startsWith: `contract-change:${c.id}:` }, readAt: null }, data: { readAt: 现在 } });
      await tx.auditLog.create({ data: { userId: byId, userName: 人?.name ?? "", action: "contract-change-withdraw", entity: "Project", entityId: projectId, at: 现在, summary: 话, detail: JSON.stringify({ 变更: c.id }) } });
      const dedupeKey = `contract-change:${c.id}:已撤回:${现在.getTime()}`;
      for (const userId of new Set([...await 还能看的(tx, org, projectId, [c.byUserId, p.ownerId]), ...财])) {
        await tx.entNotice.upsert({
          where: { userId_dedupeKey: { userId, dedupeKey } }, update: {}, select: { id: true },
          create: { userId, dedupeKey, kind: "合同变更", title: 通知文字打码(话), body: "", link: `/projects/${projectId}`, feishuStatus: "没推", feishuError: "只发站内", createdAt: 现在 },
        });
      }
    }
  });
}

/** 丢单后财务核了留下金额（大于 0）：这笔钱可能还要开票 */
export const 丢单留了钱 = (f: { cancelStatus: string | null; cancelKeepAmount: number | null } | null): boolean => f?.cancelStatus === "已核" && (f.cancelKeepAmount ?? 0) > 0;

/** 只管丢单；订单取消（异常状态）不撤，由财务看 */
export async function 丢单撤开票申请(tx: Prisma.TransactionClient, projectId: string, byId: string, 现在: Date = new Date()): Promise<void> {
  if (!财务板块开着()) return;
  await 看全部(async () => {
    const p = await tx.project.findUnique({ where: { id: projectId }, select: { name: true, result: true, ownerId: true } });
    if (!p || !丢了(p)) return;
    const 们 = await tx.entInvoiceRequest.findMany({ where: { projectId, status: "待开" }, select: { id: true, byUserId: true } });
    if (!们.length || 丢单留了钱(await tx.entProjectFinance.findUnique({ where: { projectId }, select: { cancelStatus: true, cancelKeepAmount: true } }))) return;
    const org = await 读组织于(tx);
    const 财 = await 财务收件于(tx, org, (await 财务名单们(tx, org)).map((u) => u.id), projectId, 现在);
    const 话 = `项目「${p.name}」的开票申请：项目丢单，自动撤回`;
    const 人 = await tx.user.findUnique({ where: { id: byId }, select: { name: true } });
    for (const x of 们) {
      if ((await tx.entInvoiceRequest.updateMany({ where: { id: x.id, status: "待开" }, data: { status: "已撤回" } })).count !== 1) continue;
      await tx.entNotice.updateMany({ where: { dedupeKey: `invoice-ask:${x.id}`, readAt: null }, data: { readAt: 现在 } });
      await tx.auditLog.create({ data: { userId: byId, userName: 人?.name ?? "", action: "invoice-ask-withdraw", entity: "Project", entityId: projectId, at: 现在, summary: 话, detail: JSON.stringify({ 申请: x.id }) } });
      const dedupeKey = `invoice-ask:${x.id}:已撤回`;
      for (const userId of new Set([...await 还能看的(tx, org, projectId, [x.byUserId, p.ownerId]), ...财])) {
        await tx.entNotice.upsert({
          where: { userId_dedupeKey: { userId, dedupeKey } }, update: {}, select: { id: true },
          create: { userId, dedupeKey, kind: "财务待办", title: 通知文字打码(话), body: "", link: `/projects/${projectId}`, feishuStatus: "没推", feishuError: "只发站内", createdAt: 现在 },
        });
      }
    }
  });
}
