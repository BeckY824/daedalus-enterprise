"use client";
/**
 * 首页待办「别人想在你的客户下建项目，请确认」（1213A-H10，lib/enterprise/share-confirm.ts 我要处理的待确认）：
 * 每条一行单行条 + 同意 / 拒绝（同一份 projects/ShareConfirmBar）。处理成了这一行换成一句结果，不另开页面；没有待办什么都不画
 */
import { useState } from "react";
import type { 待确认行 } from "@/lib/enterprise/share-confirm-core";
import ShareConfirmBar from "../projects/ShareConfirmBar";

export default function ShareConfirmHomeTodo({ 们 }: { 们: readonly 待确认行[] | null | undefined }) {
  const [结果, set结果] = useState<Record<string, string>>({});
  if (!们?.length) return null;
  return (
    <section className="home-share-confirm" aria-label="待你确认的项目" data-testid="home-share-confirm">
      {们.map((x) => 结果[x.projectId]
        ? <div key={x.projectId} className="sc-bar-sub" data-testid="home-share-confirm-done">{结果[x.projectId]}</div>
        : <ShareConfirmBar key={x.projectId} 行={x} 能处理 处理后={(话) => set结果((m) => ({ ...m, [x.projectId]: 话 }))} />)}
    </section>
  );
}
