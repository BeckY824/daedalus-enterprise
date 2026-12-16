"use client";
// 跟进正文（客户页、项目页、手机跟进列表同用）：有分隔线 = 总结在上、聊天原文默认收起；没有分隔线（老跟进）照旧整段显示。
// 命中词出现在原文里时自动展开（搜索命中原文）；原文始终在 DOM 里，浏览器查找也能展开。
import { useState } from "react";
import { 空显 } from "@/lib/empty-value";
import { 拆正文 } from "@/lib/enterprise/feishu-summary-text";

export function FollowContent({ content, 命中词 }: { content: string | null | undefined; 命中词?: string }) {
  const { 总结, 原文 } = 拆正文(content ?? "");
  const 命中 = !!命中词?.trim() && 原文.toLowerCase().includes(命中词.trim().toLowerCase());
  const [手开, set手开] = useState<boolean | null>(null);
  if (!总结) return <>{空显(content)}</>;
  const 开 = 手开 ?? 命中;
  return (
    <>
      <div style={{ overflowWrap: "anywhere" }}>{总结}</div>
      {原文 && (
        <details open={开} onToggle={(e) => set手开((e.currentTarget as HTMLDetailsElement).open)} style={{ marginTop: 4, maxWidth: "100%" }}>
          <summary style={{ cursor: "pointer", color: "var(--text-muted)", fontSize: 12 }}>聊天原文</summary>
          <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{原文}</div>
        </details>
      )}
    </>
  );
}
