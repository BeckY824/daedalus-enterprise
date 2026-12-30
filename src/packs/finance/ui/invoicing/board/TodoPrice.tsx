"use client";
/** 待办面板里填参考底价（T-1481）：就是项目页那张卡，摆在面板里，下面附方案附件的打开入口 */
import PriceCard from "@/packs/finance/ui/projects/id/finance/PriceCard";
import type { 待办详情 } from "@/packs/finance/lib/board/todo-detail";

type 底价块 = NonNullable<Extract<待办详情, { ok: true }>["底价"]>;

export default function TodoPrice({ projectId, 底价, 办完 }: { projectId: string; 底价: 底价块; 办完: () => void }) {
  return (
    <div data-testid="ftd-price">
      {底价.方案.map((a) => <p key={a.id}><a href={`/api/attachments/${a.id}`} target="_blank" rel="noreferrer">打开方案：{a.name}</a></p>)}
      <PriceCard projectId={projectId} 数据={底价.页} 无跳转 办完={办完} />
    </div>
  );
}
