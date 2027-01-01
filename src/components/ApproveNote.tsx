"use client";

import { useState } from "react";
import { Button, Input } from "antd";
import { 理由上限 } from "@/lib/enterprise/reject-reason";

/** 「通过」按钮旁边的「附一句」：点了才出一格，不写也能通过；值放在调用处，点通过时一起交 */
export default function ApproveNote({ 值, 改, 忙 }: { 值: string; 改: (v: string) => void; 忙?: boolean }) {
  const [开, set开] = useState(false);
  if (!开 && !值) return <Button type="link" size="small" disabled={忙} onClick={() => set开(true)}>附一句</Button>;
  return (
    <Input autoFocus size="small" style={{ flex: "1 1 200px", minWidth: 0, maxWidth: 360 }} maxLength={理由上限} disabled={忙} value={值}
      placeholder="通过时附一句（可不写）" aria-label="通过时附一句" onChange={(e) => 改(e.target.value)} />
  );
}

/** 后果框里用：框的参数是打开那一刻存下的，值自己拿着，改了回报给调用处（框关掉就卸掉，下次从空开始） */
export function ApproveNoteInDialog({ 记 }: { 记: (v: string) => void }) {
  const [值, set值] = useState("");
  return <ApproveNote 值={值} 改={(v) => { set值(v); 记(v); }} />;
}
