"use client";

import { useState } from "react";
import { Input, Button, Table, Tag, Typography } from "antd";
import { dayjs } from "@/lib/utils";
import { 按客户编号读操作日志 } from "./audit-customer-actions";
import type { 客户日志行 } from "@/lib/enterprise/audit-customer-view";
import { WhyOff } from "@/components/SchemeC";
import { 真回车 } from "@/lib/enter-key";

/**
 * 操作日志里的「客户编号」筛选（1213A-B3 审后修）：输入客户编号，列出碰过这位客户的所有操作，含一次几百位的批量操作
 * （批量操作只写一条日志、涉及的客户记在对象清单里，所以平时翻最近 200 条看不到）。动作叫法由 AuditTab 传进来（同一套）
 */
export default function AuditCustomerFilter({ 动作叫法 }: { 动作叫法: (action: string, entity: string) => string }) {
  const [值, set值] = useState("");
  const [忙, set忙] = useState(false);
  const [结果, set结果] = useState<{ 编号: string; 行们: 客户日志行[] } | null>(null);
  const [错, set错] = useState<string | null>(null);

  const 查 = async () => {
    if (忙) return;
    set忙(true);
    try {
      const r = await 按客户编号读操作日志(值);
      if (r.ok) { set结果({ 编号: r.编号, 行们: r.行们 }); set错(null); } else { set结果(null); set错(r.error); }
    } catch {
      set结果(null); set错("查询失败，请稍后再试");
    } finally { set忙(false); }
  };
  const 清 = () => { set值(""); set结果(null); set错(null); };

  return (
    <div className="audit-cust-filter">
      <div className="audit-cust-row">
        <Input
          data-set-id="audit.cust.input"
          className="audit-cust-input"
          aria-label="客户编号"
          placeholder="按客户编号查（如 NO.00123）"
          value={值}
          onChange={(e) => set值(e.target.value)}
          onPressEnter={(e) => 真回车(e) && 查()}
          allowClear
          onClear={清}
        />
        <WhyOff why={!值.trim() && "先填客户编号"}><Button data-set-id="audit.cust.btn" type="primary" loading={忙} onClick={查} disabled={!值.trim()}>查这位客户</Button></WhyOff>
      </div>
      {错 && <div role="status" className="audit-cust-msg"><Typography.Text type="secondary">{错}</Typography.Text></div>}
      {结果 && (
        <div className="audit-cust-res">
          <div className="audit-cust-res-head">{结果.编号} 的操作记录（含批量操作），共 {结果.行们.length} 条</div>
          <Table<客户日志行> data-set-id="audit.cust.table"
            rowKey="id"
            size="middle"
            dataSource={结果.行们}
            scroll={{ x: 560 }}
            pagination={{ pageSize: 10, showSizeChanger: false, hideOnSinglePage: true }}
            locale={{ emptyText: "这位客户还没有操作记录" }}
            columns={[
              { title: "时间", dataIndex: "at", width: 152, render: (v: string) => <span className="audit-at">{dayjs(v).format("YYYY-MM-DD HH:mm")}</span> },
              { title: "操作人", dataIndex: "userName", width: 96, render: (v: string) => <span className="audit-who">{v}</span> },
              { title: "动作", dataIndex: "action", width: 144, render: (v: string, r: 客户日志行) => <Tag className="audit-cust-tag">{动作叫法(v, r.entity)}</Tag> },
              { title: "记录号", dataIndex: "批次号", width: 168, ellipsis: true },
              { title: "内容", dataIndex: "summary", ellipsis: true },
            ]}
          />
        </div>
      )}
    </div>
  );
}
