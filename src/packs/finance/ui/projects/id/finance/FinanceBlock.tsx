"use client";
/** 「财务办理」（T-1482）：紧邻项目金额总览的一块，财务要动手的几张卡都在这里；一张都没有就不画。卡片用 懒卡 引 */
import { useEffect, useState } from "react";
import { 报有付款阶段卡 } from "@/packs/finance/ui/projects/id/finance/stage-prefill";
import { Button, Card } from "antd";
import { 报链接 } from "@/lib/link-focus";
import type { 回款 } from "@/packs/finance/lib/payment-db";
import type { 回款凭证数据 } from "@/lib/project/proof-card";
import { 到账落点, 待我确认的回款 } from "@/packs/finance/ui/projects/id/finance/pay-wait";
import { ProjectFold, useFoldMemo } from "@/app/(app)/projects/[id]/ProjectFold";
import { useViewAs } from "@/app/(app)/projects/[id]/view-only";
import { 办理件数 } from "@/packs/finance/ui/projects/id/finance/todo-count";
import { 懒卡 } from "@/packs/finance/ui/projects/id/finance/lazyCard";
import type { 财务板块数据 } from "@/packs/finance/ui/projects/id/finance/load";

const ContractChangeCard = 懒卡(() => import("@/packs/finance/ui/projects/id/finance/ContractChangeCard"));
const ContractExtraCard = 懒卡(() => import("@/packs/finance/ui/projects/id/finance/ContractExtraCard"));
const StageCard = 懒卡(() => import("@/packs/finance/ui/projects/id/finance/StageCard"));
const InvoiceAskCard = 懒卡(() => import("@/packs/finance/ui/projects/id/finance/InvoiceAskCard"));
const RefundCard = 懒卡(() => import("@/packs/finance/ui/projects/id/finance/RefundCard"));
const ShipmentCard = 懒卡(() => import("@/packs/finance/ui/projects/id/finance/ShipmentCard"));
const PlatformCard = 懒卡(() => import("@/packs/finance/ui/projects/id/finance/PlatformCard"));

export const 财务办理落点 = "project-finance";

/** 回款卡那份数据：到账等确认的笔数从这里数，不另下发 */
export type 到账料 = { 回款们?: 回款[] | null; 凭证?: 回款凭证数据 };

export default function FinanceBlock({ projectId, 数据, 回款们, 凭证 }: { projectId: string; 数据: 财务板块数据 } & 到账料) {
  const 看 = useViewAs();
  const { 卡 } = 数据;
  const 到账 = 看 ? 0 : 待我确认的回款(回款们, 凭证).length;
  const 件 = 看 ? 0 : 办理件数(数据) + (数据.在财务名单 ? 到账 : 0); // 名单外的系统管理员能代办，不算 TA 的待办（同 todo-count）
  // 多收的钱还没人登记退：收着就看不到，也直接展开（合同作废后最常见，不算进件数，T-1677）；按合同付足、只是结算比合同少的不是客户多付，不展开
  const 要退 = !看 && !!卡.退款?.能登记 && 卡.退款.可退.some((x) => 卡.退款!.合同付足?.[x.currency]?.还多 !== false) && !卡.退款.退款们.some((r) => r.status === "待确认");
  const 有阶段卡 = !!卡.付款阶段;
  useEffect(() => { if (有阶段卡) return 报有付款阶段卡(projectId); }, [projectId, 有阶段卡]);
  const [记开, 记下] = useFoldMemo(财务办理落点, false);
  // 有待办直接展开，不看上次收展的记忆；多出新的一件再展开；办完最后一件不当场收起，免得回执跟着没了
  const [态, set态] = useState<{ 项: string; 件: number; 开: boolean | null }>({ 项: projectId, 件, 开: 件 || 要退 ? true : null });
  if (态.项 !== projectId) set态({ 项: projectId, 件, 开: 件 || 要退 ? true : null });
  else if (态.件 !== 件) set态({ 项: projectId, 件, 开: 件 > 态.件 ? true : 态.开 });
  // 「标为平台单」那一行切换视图时不画
  const 平台 = 卡.平台单 && (卡.平台单.平台单 || !看) ? 卡.平台单 : null;
  if (![卡.合同变更, 卡.合同补充, 卡.付款阶段, 卡.开票申请, 卡.退款, 卡.发货, 平台, 到账].some(Boolean)) return null;
  return (
    <ProjectFold id={财务办理落点} 名="财务办理" 开={态.开 ?? 记开} set开={(v) => { set态({ ...态, 开: v }); if (!件) 记下(v); }}>
      <Card className="fin-block" data-testid="finance-block" title={<>财务办理{件 > 0 && <span className="fin-block-n" data-testid="finance-block-n">{件} 件待办</span>}</>}>
        {到账 > 0 && (
          <div className="fin-block-pay" data-testid="finance-block-pay">
            <span>有 {到账} 笔到账等确认</span>
            <Button size="small" type="primary" ghost onClick={() => 报链接(`?card=${到账落点}`)}>去确认</Button>
          </div>
        )}
        {卡.合同变更 && <ContractChangeCard projectId={projectId} 数据={卡.合同变更} />}
        {卡.合同补充 && <ContractExtraCard projectId={projectId} 数据={卡.合同补充} />}
        {卡.付款阶段 && <StageCard projectId={projectId} 数据={卡.付款阶段} />}
        {卡.开票申请 && <InvoiceAskCard projectId={projectId} 数据={卡.开票申请} />}
        {卡.退款 && <RefundCard projectId={projectId} 数据={卡.退款} />}
        {卡.发货 && <ShipmentCard projectId={projectId} 数据={卡.发货} />}
        {平台 && <PlatformCard projectId={projectId} 数据={平台} />}
      </Card>
    </ProjectFold>
  );
}
