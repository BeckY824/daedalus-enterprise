"use client";
/**
 * 项目页财务板块的摆放口（T-1056）。ProjectDetail 只摆 <FinanceSlots 位=…>；要办的几张卡在 FinanceBlock（财务办理），后面各单往那里加，不用再碰 ProjectDetail。
 * 卡片用 懒卡（React lazy）引，总开关关着时不下载。数据从 finance/load.ts 来，没有就不画；要不要给看在服务端判，这里不藏金额。
 */
import { 财务等待话, 财务提醒话 } from "@/packs/finance/lib/finance-required";
import { 老单建议价提醒话 } from "@/lib/project/finance-board/price-words";
import { 导入项目灰字 } from "@/lib/project-core/imported";
import type { ReactNode } from "react";
import { ProjectFold } from "@/app/(app)/projects/[id]/ProjectFold";
import { 建议价落点 } from "@/packs/finance/ui/projects/id/finance/PriceJump";
import CardMissing from "@/packs/finance/ui/projects/id/finance/CardMissing";
import FinanceBlock, { type 到账料 } from "@/packs/finance/ui/projects/id/finance/FinanceBlock";
import { 懒卡 } from "@/packs/finance/ui/projects/id/finance/lazyCard";
import type { 财务板块数据 } from "@/packs/finance/ui/projects/id/finance/load";

const PriceCard = 懒卡(() => import("@/packs/finance/ui/projects/id/finance/PriceCard"));
const ShipSteps = 懒卡(() => import("@/packs/finance/ui/projects/id/finance/ShipSteps"));

/** 总览价 = 夹在「项目金额总览」里的参考底价；单独价 = 总览卡不摆时照旧单独一块。两处只摆一处，落点 id 不重 */
export type 摆位 = "顶上" | "总览价" | "单独价" | "办理";

/** 总开关关着（没有 财务板块）什么卡都不画 */
export function FinanceSlots({ 位, projectId, 数据, 回款们, 凭证 }: { 位: 摆位; projectId: string; 数据?: 财务板块数据 } & 到账料) {
  const 卡 = 数据?.卡;
  // 顶上那一处两种排法都只摆一次：卡不在的提示挂在这里
  if (位 === "顶上") return (
    <>
      <CardMissing projectId={projectId} 在={{ 发货: !!卡?.发货, 建议成交价: !!卡?.建议成交价 }} />
      {卡?.发货进度 && <ShipSteps projectId={projectId} 数据={卡.发货进度} />}
    </>
  );
  if (!数据 || !卡) return null;
  if (位 === "办理") return <FinanceBlock projectId={projectId} 数据={数据} 回款们={回款们} 凭证={凭证} />;
  if (!卡.建议成交价) return null;
  const 价卡 = <PriceCard projectId={projectId} 数据={卡.建议成交价} />;
  return 位 === "总览价" ? <div id={建议价落点} className="amt-price">{价卡}</div> : <ProjectFold id={建议价落点} 名="参考底价">{价卡}</ProjectFold>;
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
