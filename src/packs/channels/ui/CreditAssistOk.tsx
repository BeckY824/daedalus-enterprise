"use client";

/** 归属名单协助奖行上的「算 / 不算」（T-1629）：定过的写结果、旁边能改；没传 定（不能定、看别人）只看结果。谁能定在服务端判 */
import { useState } from "react";
import { Button, Input, Space } from "antd";
import type { decideChannelAssist } from "@/packs/channels/ui/credit-actions";
import type { 归属显示行 } from "@/packs/channels/lib/credit-list";

export type 定动作 = typeof decideChannelAssist;

export default function CreditAssistOk({ 确认, 项目Id, 来访Id, 定, 定了 }: { 确认: 归属显示行["确认"]; 项目Id: string; 来访Id: string; 定?: 定动作; 定了: () => Promise<void> }) {
  const [改着, set改着] = useState(false);
  const [写原因, set写原因] = useState(false);
  const [原因, set原因] = useState("");
  const [忙, set忙] = useState(false);
  const [错, set错] = useState("");

  async function 做(ok: boolean) {
    if (!定 || 忙) return;
    set忙(true);
    set错("");
    const r = await 定(项目Id, 来访Id, ok, ok ? null : 原因.trim()).catch(() => ({ ok: false as const, error: "没连上，再点一次" }));
    if (r.ok) {
      await 定了();
      set改着(false);
      set写原因(false);
      set原因("");
    } else set错(r.error);
    set忙(false);
  }

  const 出钮 = !!定 && (!确认 || 改着);
  if (!确认 && !出钮) return null;
  return (
    <div className="chan-credit-ok">
      <Space size={8} wrap>
        {确认 && <span>{确认.ok ? "已算" : `不算：${确认.note ?? "—"}`}</span>}
        {定 && 确认 && !改着 && <Button size="small" onClick={() => set改着(true)}>改</Button>}
        {出钮 && (
          <>
            <Button size="small" disabled={忙} onClick={() => void 做(true)}>算</Button>
            <Button size="small" disabled={忙} onClick={() => set写原因((v) => !v)}>不算</Button>
          </>
        )}
      </Space>
      {出钮 && 写原因 && (
        <div className="chan-credit-ok-why">
          <Input size="small" aria-label="不算的原因" placeholder="原因（必填）" maxLength={200} value={原因} onChange={(e) => set原因(e.target.value)} />
          <Button size="small" loading={忙} disabled={!原因.trim()} onClick={() => void 做(false)}>确定</Button>
        </div>
      )}
      {错 && <div role="alert" className="chan-credit-pay-err">{错}</div>}
    </div>
  );
}
