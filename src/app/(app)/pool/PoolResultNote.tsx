"use client";

import { useState } from "react";
import { Button } from "antd";
import { CloseOutlined } from "@/components/icons";

export type 没到 = { 名: string; 原因: string };

/** 表格上方一条就地提示：这一批有几个没领到 / 没分出去，能展开看每一条为什么，可以关掉 */
export default function PoolResultNote({ 文案, 没领到, 关 }: { 文案: string; 没领到: 没到[]; 关: () => void }) {
  const [展开, set展开] = useState(false);
  return (
    <div className="pool-note" role="status">
      <div className="pool-note-h">
        <span>{文案}</span>
        {没领到.length > 0 && <Button type="link" size="small" onClick={() => set展开(!展开)}>{展开 ? "收起" : "看原因"}</Button>}
        <Button type="text" size="small" aria-label="关掉这条提示" icon={<CloseOutlined />} onClick={关} />
      </div>
      {展开 && <ul className="pool-note-list">{没领到.map((x, i) => <li key={i} className="muted">{x.名}：{x.原因}</li>)}</ul>}
    </div>
  );
}
