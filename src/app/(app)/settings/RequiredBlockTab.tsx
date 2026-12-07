"use client";

import { Table, Alert, Flex } from "antd";
import { UserCell } from "@/components/ui";
import { dayjs } from "@/lib/utils";
import type { 拦截记录行 } from "@/lib/enterprise/log-read";

/** 设置 · 必填拦截记录（销售管理看自己 + 下属，只看不导出；E-497 第 2 条）。最近 200 条由 SettingsBody 取好传进来 */
export default function RequiredBlockTab({ rows }: { rows: 拦截记录行[] }) {
  return (
    <Flex vertical gap={14}>
      <Alert
        type="info"
        showIcon
        title="你和你的下属在推进节点时被「缺必填」拦下的记录"
        description="只能看，不能导出；要导出找系统管理员。此处显示最近 200 条。"
      />
      <Table<拦截记录行> data-set-id="blocks.table"
        rowKey="id"
        size="middle"
        dataSource={rows}
        scroll={{ x: 480 }}
        pagination={{ pageSize: 20, showSizeChanger: false }}
        locale={{ emptyText: "还没有人被拦下过" }}
        columns={[
          {
            // 一行 YYYY-MM-DD HH:mm，悬停到秒；宽度同操作记录（AuditTab）152，.audit-at 是单行 nowrap
            title: "时间", dataIndex: "at", width: 152,
            render: (v: string) => (
              <span className="audit-at" title={dayjs(v).format("YYYY-MM-DD HH:mm:ss")}>
                {dayjs(v).format("YYYY-MM-DD HH:mm")}
              </span>
            ),
          },
          { title: "操作人", dataIndex: "操作人", width: 120, render: (v: string) => <UserCell name={v} size={26} /> },
          { title: "项目", dataIndex: "项目", width: 140, ellipsis: true, render: (v: string) => <span title={v}>{v}</span> },
          { title: "被拦时在", dataIndex: "节点", width: 140, ellipsis: true, render: (v: string, r) => <span title={`${v}（${r.拦法}，入口：${r.入口}）`}>{v}</span> },
          { title: "缺哪几项", dataIndex: "缺", ellipsis: true, render: (v: string) => <span title={v}>{v || "—"}</span> },
        ]}
      />
    </Flex>
  );
}
