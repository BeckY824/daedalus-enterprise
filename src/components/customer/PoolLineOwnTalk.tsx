"use client";

import { useState, useTransition } from "react";
import { dayjs } from "@/lib/utils";
import type { 我写的一页 } from "@/lib/enterprise/pool-line-own-talk";
import { 跟进方式名 } from "@/lib/follow-method";
import FollowRecording from "@/components/FollowRecording";
import { loadCustomerFeed } from "@/actions/follow-history-actions";

/** 别线公海只读页上「我写的沟通」（T-0766）：只看，没有改、删、传；客户页能往下翻，项目页只摆第一页 */
export default function PoolLineOwnTalk({ 首页, 客户 }: { 首页: 我写的一页; 客户?: string }) {
  const [行们, 设行们] = useState(首页.rows);
  const [还有, 设还有] = useState(首页.hasMore);
  const [错, 设错] = useState<string | null>(null);
  const [忙, 开始] = useTransition();
  const 再看 = () => 开始(async () => {
    const 末 = 行们.at(-1);
    if (!客户 || !末) return;
    const r = await loadCustomerFeed(客户, { occurredAt: 末.occurredAt, id: 末.id });
    if (!r.ok) return 设错(r.error);
    设行们((原) => [...原, ...r.rows]);
    设还有(r.hasMore);
  });
  return (
    <section className="rec-card" data-testid="pool-line-own-talk">
      <h2 className="rec-tl-title">我写的沟通</h2>
      {行们.map((f) => (
        <div key={f.id} className="rcd-name">
          <div className="muted">{dayjs(f.occurredAt).format("YYYY-MM-DD HH:mm")} · {跟进方式名(f)}</div>
          <div>{[f.title, f.content].filter((x) => x?.trim()).join("：")}</div>
          {(f.附件 ?? []).map((a) => a.录音 ? <FollowRecording key={a.id} 录={a} /> : <div key={a.id}><a href={`/api/attachments/${a.id}`} target="_blank" rel="noreferrer">{a.name}</a></div>)}
        </div>
      ))}
      {首页.别人 && <div className="muted">别人记的 {首页.别人.条数} 条，最近一次 {dayjs(首页.别人.最近).format("YYYY-MM-DD HH:mm")}，内容不显示</div>}
      {错 && <div role="alert">{错}</div>}
      {客户 && 还有 && <button type="button" className="rcd-link-btn" disabled={忙} onClick={再看}>看更早的</button>}
    </section>
  );
}
