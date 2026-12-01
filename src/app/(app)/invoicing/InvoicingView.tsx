"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { App, Button, Tag } from "antd";
import DataList, { type 列 } from "@/components/DataList";
import FilterSelect from "@/components/FilterSelect";
import CreatedRangeFilter from "@/components/CreatedRangeFilter";
import { PageHead } from "@/components/ui";
import { useUrlFilters } from "@/lib/url-filters";
import { 金额 } from "@/lib/currency";
import type { 开票行 } from "@/lib/project/invoice-list";
import { 勾开票列表 } from "./actions";

type 条件 = { status: string; createdFrom: string; createdTo: string };

/** 财务开票列表（E-593 一）：只摆 客户、项目 / 订单、金额、开票状态 + 勾 / 取消已开票标记；行点不进详情（不给 行链接） */
export default function InvoicingView({ 行, 总数, 页, 每页, 能勾, 条件 }: { 行: 开票行[]; 总数: number; 页: number; 每页: number; 能勾: boolean; 条件: 条件 }) {
  const router = useRouter();
  const { message } = App.useApp();
  const { f, apply, 翻页, pending } = useUrlFilters<条件>("/invoicing", 条件, 每页);
  const [忙, set忙] = useState<string | null>(null);

  const 点 = async (r: 开票行) => {
    if (忙) return;
    set忙(r.id);
    try {
      const res = await 勾开票列表(r.id, !r.已开票);
      if (!res.ok) { message.error(res.error); return; }
      router.refresh();
    } finally { set忙(null); }
  };

  const 列们: 列<开票行>[] = [
    { key: "customer", title: "客户", dataIndex: "客户", 常驻: true, width: 200 },
    { key: "order", title: "项目 / 订单", dataIndex: "订单号", width: 220 },
    {
      key: "amount", title: <span title="合同金额，可能含居间费等其他费用，不等于开票金额，开票前请核对">合同金额</span>, 列名: "合同金额", dataIndex: "金额", align: "right", width: 140,
      render: (_: unknown, r) => (r.金额 == null ? "—" : <span title={r.金额来源 === "金额" ? "取自金额（合同金额没填）" : undefined}>{金额(r.金额, r.币种)}</span>),
    },
    { key: "state", title: "开票状态", dataIndex: "已开票", width: 110, render: (_: unknown, r) => (r.已开票 ? <Tag color="green">已开票</Tag> : <Tag>未开票</Tag>) },
    {
      key: "act", title: "操作", 常驻: true, fixed: "right", width: 160,
      render: (_: unknown, r) => {
        if (!能勾 && !r.已开票) return <span title="需要系统管理员在设置里把你加进「可标已开票」名单">不能勾</span>;
        if (r.已开票) {
          return <Button size="small" disabled={!!r.取消不给 || 忙 === r.id} title={r.取消不给 ?? undefined} loading={忙 === r.id} onClick={() => void 点(r)}>取消已开票标记</Button>;
        }
        return <Button size="small" type="primary" loading={忙 === r.id} disabled={!!忙} onClick={() => void 点(r)}>标为已开票</Button>;
      },
    },
  ];

  const 有筛 = !!(f.status || f.createdFrom || f.createdTo);
  return (
    <>
      <PageHead title="开票" subtitle="已成交的订单，只列客户、项目 / 订单、合同金额、开票状态。合同金额可能含居间费等其他费用，不等于开票金额，开票前请核对" />
      <DataList<开票行>
        页="invoicing"
        回来还原
        空库={总数 === 0 && !有筛}
        列={列们}
        行={行}
        加载中={pending}
        空态={{ title: "还没有已成交的订单", hint: "有成交的订单后这里按开票状态列出，财务在这里勾已开票。" }}
        筛选={(
          <>
            <FilterSelect aria-label="开票状态" placeholder="全部开票状态" allowClear value={f.status || undefined} onChange={(v?: string) => apply({ status: v ?? "" })}
              options={[{ value: "no", label: "未开票" }, { value: "yes", label: "已开票" }]} />
            <CreatedRangeFilter from={f.createdFrom} to={f.createdTo} 改={(v) => apply(v)} />
          </>
        )}
        分页={{ 当前页: 页, 每页, 总数, 翻页 }}
      />
    </>
  );
}
