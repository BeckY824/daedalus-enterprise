"use client";

import { useState } from "react";
import { Button } from "antd";
import { 加载更早费用日志Action } from "./audit-fee-more-actions";
import type { AuditRow } from "./AuditTab";

/**
 * 操作日志「费用字段改动」翻到页数上限后的「加载更早的」（T-0506）。没有更早的（游标为空）不渲染；加载中禁用防连点；
 * 每点一次取下一批并交给表格追加（按 id 去重由 AuditTab 做），游标往前挪，取到底（服务端回空游标）按钮消失。手机上整行按钮在表格下方，不进横滚区。
 */
export default function AuditFeeMore({ 起点, 追加 }: { 起点: { at: string; id: string } | null; 追加: (行们: AuditRow[]) => void }) {
  const [游标, set游标] = useState(起点);
  const [加载中, set加载中] = useState(false);
  const [错, set错] = useState<string | null>(null);
  if (!游标) return null;
  const 点 = async () => {
    if (加载中) return;
    set加载中(true); set错(null);
    try {
      const r = await 加载更早费用日志Action(游标.at, 游标.id);
      if (!r.ok) { set错(r.error); return; }
      追加(r.行们);
      set游标(r.更早);
    } catch { set错("加载失败，请重试"); } finally { set加载中(false); }
  };
  return (
    <div style={{ marginTop: 12, textAlign: "center" }} data-testid="audit-fee-more">
      <Button data-set-id="audit.fee.more" block loading={加载中} disabled={加载中} onClick={() => void 点()}>加载更早的</Button>
      {错 && <div role="alert" style={{ marginTop: 6, color: "#cf1322", fontSize: 12 }}>{错}</div>}
    </div>
  );
}
