"use client";
/** 手填原因的那一格（T-1041）：和点选块 ReasonChips 并存，由 ConsequenceDialog 的 填写 用。差几个字边写边说，判法和服务端同一份（reason-text.ts） */
import { useId } from "react";
import { Input } from "antd";
import { 原因上限, 手填原因缺话, type 原因来源, type 原因门槛 } from "@/lib/enterprise/reason-text";

/** 门槛由服务端读好传进来（读原因门槛） */
export type 填写设定 = { 叫?: string; 门槛: 原因门槛; 来源: 原因来源; 提示?: string };

export default function ReasonWrite({ 填写, 写, on写, disabled }: { 填写: 填写设定; 写: string; on写: (s: string) => void; disabled?: boolean }) {
  const 提示id = useId();
  const 叫 = 填写.叫 ?? "原因";
  const 缺 = 手填原因缺话(写, 填写.门槛, 填写.来源);
  return (
    <div className="csq-why">
      <div className="csq-why-h">{叫}</div>
      <Input.TextArea
        aria-label={叫}
        aria-required
        aria-describedby={提示id}
        autoSize={{ minRows: 2, maxRows: 5 }}
        maxLength={原因上限}
        disabled={disabled}
        placeholder={填写.提示}
        value={写}
        onChange={(e) => on写(e.target.value)}
      />
      <div id={提示id} aria-live="polite" style={{ marginTop: 4, minHeight: 20, fontSize: 12, color: "var(--text-muted)" }}>{缺}</div>
    </div>
  );
}
