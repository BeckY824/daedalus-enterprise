"use client";

import { Input, Select } from "antd";
import type { 分配情况 } from "@/actions/lead-assign-actions";
import type { 参与状态 } from "@/lib/biz-core/lead-assign";

/** 参与名单的搜索和两个筛选（定稿 3c）。名单是整份加载好的（本月分配情况 不分页），只在页面上筛 */
export type 名单条件 = { 词: string; 线: "全部" | "内贸" | "外贸" | "两边都做"; 态: "全部" | 参与状态 };
export const 不筛: 名单条件 = { 词: "", 线: "全部", 态: "全部" };

/**
 * 线：选内贸 / 外贸时带上两边都做和没设的人；选两边都做只出勾了两边的。
 * 参与：按那一行现在的样子认。回收次数已满被暂停的算「暂停」；设了「只看某人」的写着不参与，三态里都不算。
 */
export function 筛名单(rows: 分配情况, { 词, 线, 态 }: 名单条件): 分配情况 {
  const 要 = 词.trim().toLowerCase();
  return rows.filter((r) => {
    if (要 && !r.name.toLowerCase().includes(要)) return false;
    if (线 === "两边都做" ? !r.bothLines : 线 !== "全部" && r.line !== null && r.line !== 线) return false;
    if (态 === "全部") return true;
    if (r.只看某人) return false;
    return (r.回收暂停 && r.参与状态 === "允许" ? "暂停" : r.参与状态) === 态;
  });
}

const 线选项 = [{ value: "全部", label: "全部业务线" }, ...["内贸", "外贸", "两边都做"].map((v) => ({ value: v, label: v }))];
const 态选项 = [{ value: "全部", label: "全部参与状态" }, ...["允许", "暂停", "禁止"].map((v) => ({ value: v, label: v }))];

export default function LeadAssignFilter({ 条件, 改, 筛出, 共 }: { 条件: 名单条件; 改: (x: 名单条件) => void; 筛出: number; 共: number }) {
  return (
    <div className="org-lead-bar">
      <span className="org-lead-bar-title">参与名单</span>
      {筛出 !== 共 && <span className="muted" data-testid="org-lead-count">{筛出} / {共} 人</span>}
      <Input data-set-id="assign.search" className="org-lead-search" allowClear placeholder="搜姓名" aria-label="搜姓名" data-testid="org-lead-search"
        value={条件.词} onChange={(e) => 改({ ...条件, 词: e.target.value })} />
      <Select data-set-id="assign.line" className="org-lead-pick" aria-label="按业务线看" data-testid="org-lead-line" options={线选项}
        value={条件.线} onChange={(线) => 改({ ...条件, 线: 线 as 名单条件["线"] })} />
      <Select data-set-id="assign.state" className="org-lead-pick" aria-label="按参与状态看" data-testid="org-lead-state" options={态选项}
        value={条件.态} onChange={(态) => 改({ ...条件, 态: 态 as 名单条件["态"] })} />
    </div>
  );
}
