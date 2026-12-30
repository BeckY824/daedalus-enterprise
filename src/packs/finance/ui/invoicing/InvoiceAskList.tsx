"use client";
/** 财务板块的开票处理列表（T-1056）：在途的开票申请，录发票（带着申请去项目页）或退回（必写原因） */
import { useViewAs } from "@/components/ViewAsContext";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Input, Modal } from "antd";
import DataList, { type 列 } from "@/components/DataList";
import { 全列手机卡 } from "@/components/DataListCards";
import { 金额 } from "@/lib/currency";
import { fmtDateTime } from "@/lib/utils";
import { LinkPending } from "@/components/NavProgress";
import { useFormDraft } from "@/components/FormDraft";
import type { 待开行 } from "@/packs/finance/lib/board/invoice-ask-db";
import { 退回开票申请Action } from "@/packs/finance/ui/projects/id/finance/invoice-ask-actions";

const 空 = (v: string | null) => v || <span className="muted">—</span>;

export default function InvoiceAskList({ 行 }: { 行: 待开行[] }) {
  const router = useRouter();
  const 看 = useViewAs();
  const [退, set退] = useState<待开行 | null>(null);
  const [原因, set原因] = useState("");
  const [错, set错] = useState<string | null>(null);
  const [着, set着] = useState(false);
  const [页0, set页] = useState(1);
  const 页 = Math.min(页0, Math.max(1, Math.ceil(行.length / 10))); // 退回后本页空了就退一页
  const 本页 = useMemo(() => 行.slice((页 - 1) * 10, 页 * 10), [行, 页]); // DataList 按引用认「行换了」，不能每次渲染切一份新的
  const 稿 = useFormDraft({ 键: 退 ? `开票退回:${退.id}` : null, 开: !!退, 值: { 原因 }, 带回: (v) => set原因(v.原因 ?? "") });
  const 关 = () => { set退(null); set原因(""); set错(null); };
  const 退回 = async () => {
    if (!退) return;
    set着(true);
    try {
      const r = await 退回开票申请Action(退.projectId, 退.id, 原因) as { ok: boolean; error?: string };
      if (!r.ok) { set错(r.error ?? "没退成"); return; }
      稿.存好了(); 关();
      router.refresh();
    } finally { set着(false); }
  };
  // 列全部常驻（不进列设置）；客户列 fixed: false = 不钉左
  const 列们: 列<待开行>[] = ([
    { title: "客户", dataIndex: "客户", ellipsis: true, width: 140, fixed: false },
    { title: "项目", dataIndex: "项目", width: 160, ellipsis: true, 折行: true, render: (v: string, r) => <><Link href={`/projects/${r.projectId}`}>{v}<LinkPending /></Link>{r.提示 && <div className="muted">{r.提示}</div>}</> },
    { title: "抬头", dataIndex: "title", ellipsis: true, width: 180 },
    { title: "金额", key: "金额", align: "right", width: 130, render: (_, r) => 金额(r.amount, r.currency) },
    { title: "票种税点", key: "票种税点", width: 100, render: (_, r) => `${r.invoiceKind}${r.taxRate != null ? ` ${r.taxRate}%` : ""}` },
    { title: "付款方", dataIndex: "payerName", ellipsis: true, width: 140, render: 空 },
    { title: "备注", dataIndex: "note", width: 180, 折行: true, render: 空 },
    { title: "申请人", dataIndex: "申请人", width: 90, render: 空 },
    { title: "提交时间", dataIndex: "createdAt", width: 140, render: (v: string) => fmtDateTime(v) },
    ...(看 ? [] : [{
      title: "操作", key: "act", fixed: "right" as const, width: 150, render: (_: unknown, r: 待开行) => (
        <>
          <Link href={`/projects/${r.projectId}?askId=${r.id}`}>录发票<LinkPending /></Link>
          <Button type="link" size="small" onClick={() => { 关(); set退(r); }}>退回</Button>
        </>
      ),
    }]),
  ] satisfies 列<待开行>[]).map((c) => ({ ...c, 常驻: true }));
  return (
    <section className="inv-asks" data-testid="invoice-ask-list" aria-label="开票申请">
      <h2 className="inv-asks-h">开票申请（待开 {行.length}）</h2>
      {行.length === 0 ? <div className="muted">现在没有等着开的票。负责人在项目页提了开票申请，会列在这里。</div> : (
        <DataList<待开行>
          页="invoice-asks" 列={列们} 行={本页} 空库={false} 空态={{ title: "现在没有等着开的票", hint: "销售提交开票申请后会出现在这里。", demo: false }} 单行={false}
          手机卡={全列手机卡(列们, { 名: "项目", 空不画: true })}
          分页={行.length > 10 ? { 当前页: 页, 每页: 10, 总数: 行.length, 翻页: set页 } : false}
        />
      )}
      <Modal open={!!退} title="退回开票申请" okText="退回" cancelText="取消" confirmLoading={着} okButtonProps={{ disabled: !原因.trim() }} onOk={() => void 退回()} onCancel={() => { 稿.丢掉(); 关(); }}>
        {退 && <p>{退.客户} · {退.项目}</p>}
        {稿.提示}
        <Input.TextArea aria-label="退回原因" rows={3} maxLength={200} placeholder="退回原因（必填），负责人会看到" value={原因} onChange={(e) => { set原因(e.target.value); set错(null); }} />
        {错 && <p role="alert" className="fin-err">{错}</p>}
      </Modal>
    </section>
  );
}
