/** 项目页退款卡（界面-05）的读法：退款单、能退的到账、普通单取消，连同能点哪几个按钮。只给能看合同金额的人；回 null 就不下发、不画 */
import { 包库 } from "@/lib/pack-db";
import type { SessionUser } from "@/lib/auth";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能办 } from "@/lib/enterprise/finance-people";
import { 能撤销结算确认 } from "@/lib/enterprise/permissions";
import { 北京日 } from "@/lib/enterprise/cn-workday";
import { 默认币种 } from "@/lib/currency";
import { 合同格币种, 合同格列 } from "@/lib/project/order-amount";
import { 看得到金额 } from "@/packs/finance/lib/fee-values";
import { 财务板块开着 } from "@/lib/project/finance-board/switch";
import { 元, 原到账编号 } from "@/packs/finance/lib/board/money";
import { 老单吗 } from "@/packs/finance/lib/board/stage-db";
import { 读应收 } from "@/packs/finance/lib/board/stage-receivable";
import { 读合同付足, type 付足 } from "@/packs/finance/lib/board/contract-paid";
import { 读可退 } from "@/packs/finance/lib/board/stage-view-db";
import { 是减款, 已取消项目 } from "@/packs/finance/lib/board/refund-new";
import { 能核取消 } from "@/packs/finance/lib/board/cancel-pending";
import { 发票超留下 } from "@/packs/finance/lib/board/cancel-tell";
import { 凭证开着 } from "@/lib/project/proof-switch";
import type { Prisma } from "@/generated/prisma";

const prisma = 包库("财务");

export type 退款条 = {
  id: string; kind: string; amount: number; currency: string; reason: string | null; status: string; returnReason: string | null;
  /** 退的哪笔到账：日期 */
  到账日: string | null;
  能确认: boolean; 能作废: boolean; 能退回: boolean; 能撤回: boolean; 能撤销: boolean;
};
export type 退款卡数据 = {
  退款们: 退款条[];
  能登记: boolean;
  /** 现在能退的到账：max 是这一笔最多能退多少；到账额、付款方只用来认是哪一笔（同一天几笔、可退又一样时） */
  可退: { paymentId: string; 到账日: string; 到账额: number; 付款方: string | null; currency: string; max: number; 转抵: boolean }[];
  /** 缺汇率算不出能退多少时的话 */
  缺: string | null;
  /** 按币种：这些钱里合同已付足的部分（不是客户多付） */
  合同付足?: Record<string, 付足>;
  变更们: { id: string; 名: string }[];
  取消: null | { 丢单?: true; 已核: boolean; 留下: number | null; 币: string; 能确认: boolean; 能改: boolean; /** 发票比留下的多：几张没作废；能去 = 页上有发票卡 */ 票?: { 张: number; 能去: boolean } };
};

export async function 读退款卡(me: SessionUser, projectId: string): Promise<退款卡数据 | null> {
  if (!财务板块开着()) return null;
  const org = await 权限组织();
  if (!(await 看得到金额(me, org, projectId))) return null;
  const tx = prisma as unknown as Prisma.TransactionClient;
  const [p, f, 单们, 款们] = await Promise.all([
    prisma.project.findFirst({ where: { id: projectId, deletedAt: null }, select: { ownerId: true, pooledAt: true, currency: true, result: true, exceptionCategoryId: true, ...合同格列 } }),
    prisma.entProjectFinance.findUnique({ where: { projectId }, select: { platformOrder: true, cancelStatus: true, cancelKeepAmount: true, cancelKeepCurrency: true } }),
    prisma.entRefund.findMany({ where: { projectId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
    prisma.entProjectPayment.findMany({ where: { projectId, confirmedAt: { not: null } }, select: { id: true, paidAt: true, currency: true, amount: true, payerName: true } }),
  ]);
  if (!p) return null;
  const 普通 = !f?.platformOrder, 已核 = 普通 && f?.cancelStatus === "已核", 取消了 = 普通 && (已核 || (已取消项目(p) && (await 能核取消(projectId))));
  if (!单们.length && !款们.length && !取消了) return null;

  const 财 = 能办("财务", me, org), 公海 = !!p.pooledAt;
  const 能登记 = !公海 && 普通 && (财 || p.ownerId === me.id) && 款们.length > 0;
  const 能撤销 = 能撤销结算确认(me, org);
  const 日 = new Map(款们.map((r) => [r.id, 北京日(r.paidAt)]));
  const 退款们 = 单们.map((r): 退款条 => {
    const 待 = !公海 && r.status === "待确认";
    return {
      id: r.id, kind: r.kind, amount: r.amount, currency: r.currency, reason: r.reason, status: r.status, returnReason: r.returnReason,
      到账日: 日.get(原到账编号(r.paymentId)) ?? null,
      能确认: 待 && 财, 能作废: 待 && 财, 能退回: 待 && 财, 能撤回: 待 && (r.byUserId === me.id || p.ownerId === me.id), 能撤销: !公海 && r.status === "已确认" && 能撤销,
    };
  });

  const 可 = 能登记 ? await 读可退(tx, projectId, await 老单吗(projectId)) : null;
  const 可退 = !可 ? [] : [...可.上限].flatMap(([paymentId, 分数]) => {
    const 原 = 原到账编号(paymentId), 款 = 款们.find((r) => r.id === 原);
    return 款 && 分数 > 0 ? [{ paymentId, 到账日: 日.get(原)!, 到账额: 款.amount, 付款方: 款.payerName, currency: 款.currency, max: 元(分数), 转抵: 原 !== paymentId }] : [];
  });
  const 变更们 = 能登记 && 可退.length
    ? (await prisma.entContractChange.findMany({ where: { projectId, status: "已生效" }, orderBy: [{ effectiveAt: "desc" }, { createdAt: "desc" }] }))
      .filter(是减款).map((c) => ({ id: c.id, 名: `${c.effectiveAt ? `${北京日(c.effectiveAt)} ` : ""}${c.kind}` }))
    : [];

  const 合同付足 = 可退.length ? await 读合同付足(tx, projectId) : {};
  let 取消: 退款卡数据["取消"] = null;
  if (取消了) {
    const 应 = 已核 ? null : await 读应收(tx, projectId);
    const 行 = 应 && 应 !== "平台单" ? 应.行们 : null;
    取消 = {
      ...(p.result === "丢单" ? { 丢单: true as const } : {}), 已核, 留下: 已核 ? f!.cancelKeepAmount : null,
      币: (已核 ? f!.cancelKeepCurrency : 行?.length === 1 ? 行[0].币种 : null) || 合同格币种(p) || 默认币种,
      能确认: !已核 && 财 && !公海, 能改: 已核 && 财 && !公海,
    };
    if (已核) {
      const { 张 } = 发票超留下(p, f, await prisma.entProjectInvoice.findMany({ where: { projectId, voidedAt: null }, select: { currency: true, amount: true } }));
      if (张) 取消.票 = { 张, 能去: 凭证开着() };
    }
  }
  return { 退款们, 能登记: 能登记 && !取消?.能确认, 可退, ...(Object.keys(合同付足).length ? { 合同付足 } : {}), 缺: 可?.缺 ?? null, 变更们, 取消 };
}
