"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { App, Button, Input, Modal, Popover, Tag } from "antd";
import AmountInput, { 金额认不出 } from "@/components/AmountInput";
import DataList, { type 列 } from "@/components/DataList";
import FilterSelect from "@/components/FilterSelect";
import CreatedRangeFilter from "@/components/CreatedRangeFilter";
import { PageHead } from "@/components/ui";
import { useUrlFilters } from "@/lib/url-filters";
import { 金额 } from "@/lib/currency";
import type { 开票行 } from "@/lib/project/invoice-list";
import { 可开票金额, 手改原因上限 } from "@/lib/project/invoice-amount";
import { 勾开票列表, 改开票金额 } from "./actions";

type 条件 = { status: string; createdFrom: string; createdTo: string };

/** 财务开票列表（E-593 一；E-628 金额改成可开票金额）：只摆 客户、项目 / 订单、可开票金额、开票状态 + 勾 / 取消已开票标记；行点不进详情（不给 行链接） */
export default function InvoicingView({ 行, 总数, 页, 每页, 能勾, 条件 }: { 行: 开票行[]; 总数: number; 页: number; 每页: number; 能勾: boolean; 条件: 条件 }) {
  const router = useRouter();
  const { message } = App.useApp();
  const { f, apply, 翻页, pending } = useUrlFilters<条件>("/invoicing", 条件, 每页);
  const [忙, set忙] = useState<string | null>(null);
  // 手改可开票金额（E-628）：弹窗里填新值（空 = 恢复按公式算）+ 原因（必填）
  const [改, set改] = useState<开票行 | null>(null);
  const [新值, set新值] = useState<number | null>(null);
  const [原因, set原因] = useState("");
  const [存着, set存着] = useState(false);
  const [弹错, set弹错] = useState("");
  const 开改 = (r: 开票行) => { set改(r); set新值(r.已手改 ? r.可开票金额 : null); set原因(""); set弹错(""); };
  const 存改 = async () => {
    if (!改 || 存着) return;
    if (金额认不出(新值)) { set弹错("金额要填不小于 0 的数字"); return; }
    if (!原因.trim()) { set弹错("请填写手改的原因"); return; }
    set存着(true);
    try {
      const res = await 改开票金额(改.id, 新值, 原因);
      if (!res.ok) { set弹错(res.error); return; }
      if (!res.变了) { set弹错("金额和现在一样，无需保存"); return; }
      set改(null);
      router.refresh();
    } catch {
      set弹错("保存没成功，请稍后再试");
    } finally { set存着(false); }
  };

  const 点 = async (r: 开票行) => {
    if (忙) return;
    set忙(r.id);
    try {
      const res = await 勾开票列表(r.id, !r.已开票);
      if (!res.ok) { message.error({ content: res.error, duration: 10 }); return; }
      router.refresh();
    } finally { set忙(null); }
  };

  const 列们: 列<开票行>[] = [
    { key: "customer", title: "客户", dataIndex: "客户", 常驻: true, width: 200 },
    { key: "order", title: "项目 / 订单", dataIndex: "订单号", width: 220 },
    {
      key: "amount", title: <span title="合同金额 − 居间费 − 其他费用；财务手改过的以手改值为准">可开票金额</span>, 列名: "可开票金额", dataIndex: "可开票金额", align: "right", width: 170,
      render: (_: unknown, r) => {
        if (r.可开票金额 == null) return "—";
        const 空 = (n: number | null) => (n == null ? "—" : 金额(n, r.币种));
        const 公式 = 可开票金额({ contractAmount: r.合同金额, brokerFee: r.居间费, otherFee: r.其他费用, invoiceAmountOverride: null }).值;
        const 明细 = `合同金额 ${空(r.合同金额)}；居间费 ${空(r.居间费)}；其他费用 ${空(r.其他费用)}${r.已手改 ? `；按公式算 ${空(公式)}；财务手改过，以手改值为准` : ""}`;
        const 负 = r.可开票金额 < 0;
        return (
          <Popover trigger="click" content={<div role="note">{明细.split("；").map((x) => <div key={x}>{x}</div>)}{负 && <div className="inv-neg-hint">费用超过合同金额，请核对</div>}</div>}>
            <span role="button" tabIndex={0} className={负 ? "inv-tip inv-neg" : "inv-tip"} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.currentTarget.click(); } }}>
              {金额(r.可开票金额, r.币种)}{r.已手改 && <Tag color="orange">已手改</Tag>}{负 && <span className="inv-neg-hint">核对</span>}
            </span>
          </Popover>
        );
      },
    },
    { key: "state", title: "开票状态", dataIndex: "已开票", width: 110, render: (_: unknown, r) => (r.已开票 ? <Tag color="green">已开票</Tag> : <Tag>未开票</Tag>) },
    {
      key: "act", title: "操作", 常驻: true, fixed: "right", width: 270,
      render: (_: unknown, r) => {
        if (!能勾 && !r.已开票) return <span title="需要系统管理员在设置里把你加进「可标已开票」名单">不能勾</span>;
        if (r.已开票) {
          return <Button size="small" disabled={!!r.取消不给 || 忙 === r.id} title={r.取消不给 ?? undefined} loading={忙 === r.id} onClick={() => void 点(r)}>取消已开票标记</Button>;
        }
        return (
          <>
            <Button size="small" type="primary" loading={忙 === r.id} disabled={!!忙} onClick={() => void 点(r)}>标为已开票</Button>
            {" "}
            <Button size="small" disabled={!!忙} onClick={() => 开改(r)}>改可开票金额</Button>
          </>
        );
      },
    },
  ];

  const 有筛 = !!(f.status || f.createdFrom || f.createdTo);
  return (
    <>
      <PageHead title="开票" subtitle="已成交的订单，只列客户、项目 / 订单、可开票金额、开票状态。可开票金额 = 合同金额 − 居间费 − 其他费用，明细悬停看；公式不对可手改（要写原因）" />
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
      <Modal
        open={!!改}
        title="改可开票金额"
        okText="保存"
        cancelText="取消"
        confirmLoading={存着}
        onOk={() => void 存改()}
        onCancel={() => set改(null)}
      >
        {改 && (
          <>
            <p className="inv-adjust-line">{改.客户} · {改.订单号}</p>
            <p className="inv-adjust-line">现在：{改.可开票金额 == null ? "—" : 金额(改.可开票金额, 改.币种)}{改.已手改 ? "（已手改）" : ""}</p>
            <AmountInput aria-label="新的可开票金额" min={0} max={1e12} precision={2} currency={改.币种} placeholder="新的可开票金额，留空 = 恢复按公式算" value={新值} onChange={(v) => set新值(v)} />
            <Input.TextArea aria-label="手改原因" rows={3} maxLength={手改原因上限} placeholder="原因（必填），会记进操作记录" value={原因} onChange={(e) => set原因(e.target.value)} />
            {弹错 && <p role="alert" className="inv-adjust-err">{弹错}</p>}
          </>
        )}
      </Modal>
    </>
  );
}
