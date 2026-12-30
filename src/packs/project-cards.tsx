"use client";
/**
 * 装配层：项目详情页上财务的几张卡（解耦，T-1707）。底座页面只从这里取，不直接引财务的文件。
 * 装着时原样渲染、props 原样传；没装时什么都不出。顶层不许调用口，装没装在渲染时才问。
 */
import type { ComponentType } from "react";
import { 装着 } from "./installed";
import type { 包名 } from "@/lib/pack-slots";
import { ProjectPaymentsCard } from "@/packs/finance/ui/projects/id/finance/PaymentsCard";
import ProjectAmountCard, { 摆金额总览卡, 预计成交行, 钱组行, 回款行, 已开票行, type 金额格上下文 } from "@/packs/finance/ui/projects/id/ProjectAmountCard";
import { OrderFxDetail } from "@/packs/finance/ui/projects/id/OrderFx";
import { FinanceSlots, 进程尾条 } from "@/packs/finance/ui/projects/id/finance/FinanceSlots";
import { AcceptDayCell } from "@/packs/finance/ui/projects/id/finance/AcceptDay";
import { ProjectCommissionCard } from "@/packs/finance/ui/projects/id/ProjectCommission";
import { ProjectInvoiceCard } from "@/packs/finance/ui/projects/id/ProjectInvoiceCard";

export type { 财务板块数据 } from "@/packs/finance/ui/projects/id/finance/load";
export type { 关着可开票格 } from "@/packs/finance/lib/invoice-closed";
export type { 结算格 } from "@/packs/finance/lib/settle-view";
export type { 提成卡 } from "@/packs/finance/lib/commission";
export type { 已退款 } from "@/packs/finance/lib/payment-pct";
export type { 回款 } from "@/packs/finance/lib/payment-db";

export function 财务卡口of(装: (包: 包名) => boolean = 装着) {
  const 壳 = <P extends object>(卡: ComponentType<P>) =>
    function 财务壳(props: P) {
      const C = 卡;
      return 装("财务") ? <C {...props} /> : null;
    };
  return {
    /** 外面还套着一层折叠壳的卡先问一句，没装时连壳也不摆 */
    有财务: (): boolean => 装("财务"),
    ProjectPaymentsCard: 壳(ProjectPaymentsCard),
    ProjectAmountCard: 壳(ProjectAmountCard),
    OrderFx: 壳(OrderFxDetail),
    FinanceSlots: 壳(FinanceSlots),
    进程尾条: 壳(进程尾条),
    AcceptDayCell: 壳(AcceptDayCell),
    ProjectCommissionCard: 壳(ProjectCommissionCard),
    ProjectInvoiceCard: 壳(ProjectInvoiceCard),
    /* 金额几行是直接调用的函数，不是组件：照样调用，免得卡身里多一层 */
    摆金额总览卡: (p: Parameters<typeof 摆金额总览卡>[0]): boolean => 装("财务") && 摆金额总览卡(p),
    预计成交行: (c: 金额格上下文) => (装("财务") ? 预计成交行(c) : null),
    钱组行: (c: 金额格上下文) => (装("财务") ? 钱组行(c) : null),
    回款行: (c: 金额格上下文, 带比?: boolean) => (装("财务") ? 回款行(c, 带比) : null),
    已开票行: (c: 金额格上下文) => (装("财务") ? 已开票行(c) : null),
  };
}
export const 财务卡口 = 财务卡口of();
