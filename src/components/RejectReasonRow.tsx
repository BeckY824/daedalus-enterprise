"use client";

import { useState } from "react";
import { Button, Input, Space } from "antd";
import { 理由上限, 缺驳回理由话 } from "@/lib/enterprise/reject-reason";

/** 点了「拒绝」就地出的一行：写了理由才交；没提交就什么都没发生 */
export default function RejectReasonRow({ 忙, 交, 取消 }: { 忙?: boolean; 交: (理由: string) => void; 取消: () => void }) {
  const [理由, set理由] = useState("");
  const [缺, set缺] = useState(false);
  const 提交 = () => (理由.trim() ? 交(理由.trim()) : set缺(true));
  return (
    <div style={{ flex: "1 1 100%", minWidth: 0 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <Input autoFocus style={{ flex: "1 1 200px", minWidth: 0 }} maxLength={理由上限} value={理由} placeholder="驳回理由（必填）" aria-label="驳回理由"
          onChange={(e) => { set理由(e.target.value); set缺(false); }} onPressEnter={提交} />
        <Space>
          <Button onClick={取消}>取消</Button>
          <Button danger loading={忙} onClick={提交}>确认拒绝</Button>
        </Space>
      </div>
      {缺 && <div role="alert" className="cd-task-err">{缺驳回理由话}</div>}
    </div>
  );
}
