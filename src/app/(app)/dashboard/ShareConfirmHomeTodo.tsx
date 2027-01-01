"use client";
/**
 * 首页待办「别人想在你的客户下建项目，请确认」（1213A-H10，lib/enterprise/share-confirm.ts 我要处理的待确认）：
 * 每条一行单行条 + 同意 / 拒绝（同一份 projects/ShareConfirmBar）。处理成了这一行换成一句结果，不另开页面；没有待办什么都不画
 */
import { useState } from "react";
import type { 待确认行 } from "@/lib/enterprise/share-confirm-core";
import ShareConfirmBar from "@/components/project/ShareConfirmBar";

type 结果表 = Record<string, { 话: string; 行: 待确认行 }>;

export default function ShareConfirmHomeTodo({ 们 }: { 们: readonly 待确认行[] | null | undefined }) {
  const [结果, set结果] = useState<结果表>({});
  // 点同意 / 拒绝后服务端会重拉首页，处理掉的这一条（最后一条时整份列表）就不在 们 里了：结果句连同当时那一行存在本地，照样留着给人看到
  const 在列 = new Set((们 ?? []).map((x) => x.projectId));
  const 已处理但已不在列 = Object.values(结果).filter((r) => !在列.has(r.行.projectId));
  if (!们?.length && !已处理但已不在列.length) return null;
  const 结果句 = (话: string, id: string) => <div key={id} className="sc-bar-sub sc-bar-sub-flush" role="status" data-testid="home-share-confirm-done">{话}</div>;
  return (
    <section className="home-share-confirm" aria-label="待你确认的项目" data-testid="home-share-confirm">
      {(们 ?? []).map((x) => 结果[x.projectId]
        ? 结果句(结果[x.projectId].话, x.projectId)
        : <ShareConfirmBar key={x.projectId} 行={x} 能处理 处理后={(话) => set结果((m) => ({ ...m, [x.projectId]: { 话, 行: x } }))} />)}
      {已处理但已不在列.map((r) => 结果句(r.话, r.行.projectId))}
    </section>
  );
}
