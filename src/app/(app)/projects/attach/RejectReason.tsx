"use client";

import { useState } from "react";
import { Button, Input } from "antd";

/** 拒绝钮就地变成原因框（T-1685）：样式同 InlineConfirm，不弹窗、不自动收（打字中途收走等于白写）。空着点由服务端回「请写拒绝原因」 */
export default function RejectReason({ 禁, 忙, 做 }: { 禁: boolean; 忙: boolean; 做: (原因: string) => void }) {
  const [开, set开] = useState(false);
  const [因, set因] = useState("");
  if (!开) return <Button size="small" disabled={禁} onClick={() => set开(true)}>拒绝</Button>;
  return (
    <span className="inlc-ask" data-tone="neutral">
      <Input
        size="small" autoFocus maxLength={200} className="rc-invite-sel" aria-label="拒绝原因" placeholder="拒绝原因（对方看得到）" value={因}
        onChange={(e) => set因(e.target.value)}
        onPressEnter={(e) => { if (!e.nativeEvent.isComposing) 做(因); }}
        onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); set开(false); } }}
      />
      <span className="inlc-keys">
        <button type="button" className="inlc-yes" disabled={忙} aria-busy={忙 || undefined} onClick={() => 做(因)}>拒绝</button>
        <button type="button" className="inlc-no" onClick={() => set开(false)}>取消</button>
      </span>
    </span>
  );
}
