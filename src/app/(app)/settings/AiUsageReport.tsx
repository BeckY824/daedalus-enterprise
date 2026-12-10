"use client";

import { Divider, Flex, Table, Typography } from "antd";
import type { 用量行 } from "@/lib/enterprise/credit-usage-report";

/**
 * AI 用量「人 × 功能 × 天」（T-0208）：最近 14 个北京日，每行 = 某天某人用某功能；token 空 = 那几次回包没带用量（或上线前的老记录），只计次、不计量。
 */
export default function AiUsageReport({ 行 }: { 行: 用量行[] }) {
  return (
    <div className="ai-usage-report">
      <Divider />
      <Flex vertical gap={4}>
        <Typography.Text strong>每人每次 AI 用量</Typography.Text>
        <Typography.Text type="secondary">最近 14 天（北京日）。token 为空的行只计次；token 数从功能上线那天起才有</Typography.Text>
      </Flex>
      <Table<用量行>
        data-set-id="ai.usage_report"
        rowKey={(r) => `${r.日}|${r.用户id}|${r.入口}`}
        size="small"
        dataSource={行}
        scroll={{ x: 560 }}
        pagination={{ pageSize: 20, showSizeChanger: false, hideOnSinglePage: true }}
        locale={{ emptyText: "最近 14 天还没有记账的 AI 调用" }}
        columns={[
          { title: "日期", dataIndex: "日", width: 104 },
          { title: "成员", dataIndex: "用户名", width: 96, ellipsis: true },
          { title: "功能", dataIndex: "功能", width: 112, ellipsis: true },
          { title: "次数", dataIndex: "次数", width: 56, align: "right" },
          { title: "点数", dataIndex: "点数", width: 56, align: "right" },
          { title: "token", dataIndex: "token", width: 80, align: "right", render: (v: number | null, r) => (v === null ? "—" : r.有token次数 < r.次数 ? `${v}（${r.有token次数}/${r.次数} 次）` : v) },
          { title: "模型", dataIndex: "模型", ellipsis: true, render: (m: string[]) => (m.length ? m.join("、") : "—") },
        ]}
      />
    </div>
  );
}
