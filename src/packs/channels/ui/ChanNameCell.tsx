"use client";
import { Tag, Tooltip } from "antd";

/** 渠道列表的名字格：点名字开详情；历史专用、余额低的名旁带一个小标。余额列在 1200–1599 宽默认收起，收起时低余额靠这个标（显隐在 chan-default-cols.css，T-1135） */
export function 渠道名格({ 名, 历史专用, 余额低, on看 }: { 名: string; 历史专用?: boolean; 余额低: boolean; on看: () => void }) {
  const 按钮 = <button type="button" className={`link-plain link-strong chan-name${历史专用 || 余额低 ? " chan-shrink" : ""}`} title={名} aria-label={`${名} 的详情`} aria-haspopup="dialog" onClick={on看}>{名}</button>;
  if (!历史专用 && !余额低) return 按钮;
  return (
    <span className="chan-tags">
      {按钮}
      {历史专用
        ? <Tooltip title="历史专用：只承载历史客户，不进按渠道的统计"><Tag>历史专用</Tag></Tooltip>
        : <Tag color="error" className="chan-bal-tag chan-low-mini">余额低</Tag>}
    </span>
  );
}
