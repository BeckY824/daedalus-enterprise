"use client";

import Link from "next/link";
import { Card, Table, Typography } from "antd";
import type { ColumnsType } from "antd/es/table";
import { LinkPending } from "@/components/NavProgress";
import { useBusiness } from "@/lib/business-client";
import { 空值符 } from "@/lib/empty-value";
import { useNarrow } from "@/lib/roster";
import type { 离职待交接 } from "@/lib/enterprise/offboard-handover";
import CardTable from "../attach/CardTable";
import { 成行, type 待交接行 } from "./handover-rows";

const 省略 = { display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;

/**
 * 「待交接」（M-公海-49 / 50 / 52：客户定的三态上线前置）：两种来源合成一张表——
 *   停用账号名下、被三态夜扫标了「待交接」的客户（T12）；离职交接还在等接手人确认的客户（T6，挂起天数从发起那天算）。
 * 四列必须有：待交接（客户）、挂起天数、原负责人、原直属上级；另加一列状态区分来源。挂起超过 15 个工作日或 30 个自然日（先到者）的行标红。
 * 只读：交给谁照旧在下面各人的卡片里交（用户 11-12 定）。久挂的排前面；一个都没有就不摆
 */
export default function TriPending({ 人们 }: { 人们: 离职待交接[] }) {
  const b = useBusiness();
  const 窄 = useNarrow("(max-width: 767px)"), 省 = 窄 ? undefined : 省略; // 手机是卡片，字要看全、不省略
  const 行们: 待交接行[] = 人们
    .flatMap((p) => p.客户.flatMap((c) => { const r = 成行(p, c); return r ? [r] : []; }))
    .sort((a, b2) => b2.挂起天数 - a.挂起天数 || (a.name < b2.name ? -1 : a.name > b2.name ? 1 : 0));
  if (!行们.length) return null;
  const 超期数 = 行们.filter((r) => r.超期).length;
  const 列: ColumnsType<待交接行> = [
    { title: "待交接", dataIndex: "name", ellipsis: true, render: (v: string, r) => <Link href={`/customers/${r.id}`} title={v} style={省}>{v}<LinkPending /></Link> },
    { title: "状态", dataIndex: "状态", width: "18%", ellipsis: true, render: (v: string, r) => <span title={r.状态说明} style={省}>{v}</span> },
    {
      // 超期的行除了底色，格子里也写「超期」（不靠颜色认），放最前免得窄屏被省略掉
      title: "挂起天数", key: "days", width: 204, ellipsis: true,
      render: (_: unknown, r) => {
        const 字 = `${r.超期 ? "超期 · " : ""}${r.挂起天数} 天 · ${r.挂起工作日} 个工作日`;
        return (
          <span className={r.超期 ? "tri-overdue-n" : undefined} style={省} title={r.超期 ? `${字}：已超过 15 个工作日或 30 个自然日（哪条先到算哪条）` : 字}>
            {字}
          </span>
        );
      },
    },
    { title: "原负责人", dataIndex: "原负责人", width: "16%", ellipsis: true, render: (v: string) => <span title={`${v}（已停用）`} style={省}>{v}（已停用）</span> },
    { title: "原直属上级", dataIndex: "原直属上级", width: "16%", ellipsis: true, render: (v: string | null) => <span title={v ?? undefined} style={省}>{v ?? 空值符}</span> },
  ];
  return (
    <Card size="small" className="tri-pending wmod" title={`已标待交接 / 等确认（${行们.length}）${超期数 ? ` · 超期 ${超期数}` : ""}`}>
      <Typography.Paragraph type="secondary" className="tri-pending-p">
        已停用账号名下、到了回收节点被标「待交接」的{b.customer}，和离职交接还在等接手人确认的{b.customer}。挂起超过 15 个工作日或 30 个自然日（哪条先到算哪条）的标红；交给谁在下面各人的卡片里交。
      </Typography.Paragraph>
      {窄 ? <CardTable<待交接行> rowKey="id" 列={列} 行={行们} 名="name" x={0} /> : <Table<待交接行>
        size="small"
        rowKey="id"
        tableLayout="fixed"
        columns={列}
        dataSource={行们}
        rowClassName={(r) => (r.超期 ? "tri-overdue" : "")}
        pagination={行们.length > 20 ? { pageSize: 20, size: "small", showSizeChanger: false } : false}
      />}
    </Card>
  );
}
