"use client";
/**
 * 项目页财务板块的摆放口（T-1056）。ProjectDetail 只摆三处 <FinanceSlots 位=…>，后面各单在这里加自己的卡片，不用再碰 ProjectDetail。
 * 卡片用 懒卡（React lazy）引，总开关关着时不下载。数据从 finance/load.ts 来，没有就不画；要不要给看在服务端判，这里不藏金额。
 */
import { 财务等待话, 财务提醒话 } from "@/lib/project/finance-required";
import { 老单建议价提醒话 } from "@/lib/project/finance-board/price-words";
import { 导入项目灰字 } from "@/lib/project/imported";
import type { ReactNode } from "react";
import { ProjectFold } from "../ProjectFold";
import { 建议价落点 } from "./PriceJump";
import CardMissing from "./CardMissing";
import { 懒卡 } from "./lazyCard";
import type { 财务板块数据 } from "./load";

const ContractChangeCard = 懒卡(() => import("./ContractChangeCard"));
const PriceCard = 懒卡(() => import("./PriceCard"));
const InvoiceAskCard = 懒卡(() => import("./InvoiceAskCard"));
const ShipSteps = 懒卡(() => import("./ShipSteps"));
const ContractExtraCard = 懒卡(() => import("./ContractExtraCard"));
const StageCard = 懒卡(() => import("./StageCard"));
const PlatformCard = 懒卡(() => import("./PlatformCard"));
const RefundCard = 懒卡(() => import("./RefundCard"));
const ShipmentCard = 懒卡(() => import("./ShipmentCard"));

export type 摆位 = "顶上" | "合同后" | "发票后";
type 卡参 = { projectId: string; 卡: 财务板块数据["卡"] };

const 摆法: Record<摆位, (x: 卡参) => ReactNode> = {
  顶上: ({ projectId, 卡 }) => (
    <>
      {/* —— 发货进度 —— */}
      {卡.发货进度 && <ShipSteps projectId={projectId} 数据={卡.发货进度} />}
    </>
  ),
  合同后: ({ projectId, 卡 }) => (
    <>
      {/* —— 参考底价 —— */}
      {卡.建议成交价 && <ProjectFold id={建议价落点} 名="参考底价"><PriceCard projectId={projectId} 数据={卡.建议成交价} /></ProjectFold>}
      {/* —— 合同变更 —— */}
      {卡.合同变更 && <ContractChangeCard projectId={projectId} 数据={卡.合同变更} />}
      {/* —— 合同补充 —— */}
      {卡.合同补充 && <ContractExtraCard projectId={projectId} 数据={卡.合同补充} />}
      {/* —— 付款阶段 —— */}
      {卡.付款阶段 && <StageCard projectId={projectId} 数据={卡.付款阶段} />}
      {/* —— 平台单 —— */}
      {卡.平台单 && <PlatformCard projectId={projectId} 数据={卡.平台单} />}
    </>
  ),
  发票后: ({ projectId, 卡 }) => (
    <>
      {/* —— 开票申请 —— */}
      {卡.开票申请 && <InvoiceAskCard projectId={projectId} 数据={卡.开票申请} />}
      {/* —— 退款 —— */}
      {卡.退款 && <RefundCard projectId={projectId} 数据={卡.退款} />}
      {/* —— 发货 —— */}
      {卡.发货 && <ShipmentCard projectId={projectId} 数据={卡.发货} />}
    </>
  ),
};

/** 总开关关着（没有 财务板块）什么卡都不画 */
export function FinanceSlots({ 位, projectId, 数据 }: { 位: 摆位; projectId: string; 数据?: 财务板块数据 }) {
  const 卡们 = 数据 ? 摆法[位]({ projectId, 卡: 数据.卡 }) : null;
  // 顶上那一处两种排法都只摆一次：卡不在的提示挂在这里
  return 位 === "顶上" ? <><CardMissing projectId={projectId} 在={{ 发货: !!数据?.卡.发货, 建议成交价: !!数据?.卡.建议成交价 }} />{卡们}</> : 卡们;
}

/** 进程卡最下面几条（从 ProjectDetail 搬来）：必填齐了、等财务、只提醒、导入订单豁免 */
export function 进程尾条({ p, 齐话 }: {
  p: { 必填: { 还差: string[] } | null; result: string | null; 财务等待?: Parameters<typeof 财务等待话>[0]; 财务板块?: 财务板块数据; 导入订单豁免?: true };
  齐话: ReactNode;
}) {
  const 提醒 = p.财务板块?.提醒;
  return (
    <>
      {p.必填 && !p.result && !p.必填.还差.length && !p.财务等待 && (
        <div className="proj-miss is-ok"><div className="proj-miss-t">{齐话}</div></div>
      )}
      {p.财务等待 && !p.result && <div className="proj-miss" data-testid="proj-finance-wait"><div className="proj-miss-t">{财务等待话(p.财务等待)}</div></div>}
      {提醒 && !p.result && <div className="proj-miss" data-testid="proj-finance-remind"><div className="proj-miss-t">{财务提醒话(提醒)}</div></div>}
      {p.财务板块?.建议价提醒 && !p.result && <div className="proj-miss" data-testid="proj-price-remind"><div className="proj-miss-t">{老单建议价提醒话}</div></div>}
      {p.导入订单豁免 && (
        <div className="proj-import-exempt" data-testid="proj-import-order-exempt">
          {导入项目灰字}
        </div>
      )}
    </>
  );
}
