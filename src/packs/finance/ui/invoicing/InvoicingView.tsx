"use client";

import { useViewAs, 看别人时收 } from "@/components/ViewAsContext";
import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { App, Button, Input, Modal, Popover, Tag } from "antd";
import { InfoCircleOutlined } from "@/components/icons";
import AmountInput, { 金额认不出 } from "@/components/AmountInput";
import DataList, { type 列 } from "@/components/DataList";
import { 全列手机卡 } from "@/components/DataListCards";
import { FilterEmpty } from "@/components/EmptyBlock";
import ListSearch from "@/components/ListSearch";
import ResetFilters from "@/components/ResetFilters";
import FilterSelect from "@/components/FilterSelect";
import CreatedRangeFilter from "@/components/CreatedRangeFilter";
import SegTabs from "@/components/SegTabs";
import { PageHead, RowLink } from "@/components/ui";
import { useUrlFilters } from "@/lib/url-filters";
import { 金额 } from "@/lib/currency";
import type { 开票行 } from "@/packs/finance/lib/invoice-list";
import { 开票三态字, 原勾没填金额话 } from "@/lib/project-core/invoiced-words";
import { 手改原因上限 } from "@/lib/project-core/invoice-amount";
import { 币种不同话 } from "@/packs/finance/lib/fee-formula";
import { 已开票撤回天数 } from "@/lib/project-core/invoiced-words";
import { 开票比字 } from "@/packs/finance/lib/settle-view";
import { 出错原话 } from "@/lib/stale-deploy";
import { 勾开票列表, 改开票金额, 导出核对表Action } from "@/packs/finance/ui/invoicing/actions";
import { 导出图标 } from "@/components/IoIcons";
import { showUndo } from "@/components/UndoBar";

type 条件 = { keyword: string; status: string; createdFrom: string; createdTo: string };

/** 财务页的页签条（财务板块开着才摆）；选中项记在地址 ?tab= */
export function FinanceTabs({ 当前 }: { 当前: "待办" | "总览" | "批次" | "开票" }) {
  const router = useRouter();
  return (
    <SegTabs
      ariaLabel="财务页签"
      value={当前}
      onChange={(v) => router.push(`/invoicing?tab=${v}`, { scroll: false })}
      options={[{ value: "待办", label: "待办" }, { value: "总览", label: "总览" }, { value: "批次", label: "平台批次" }, { value: "开票", label: "开票列表" }]}
    />
  );
}

/** 空值的横线：柔灰（T-1800） */
const 空格 = <span className="muted">—</span>;

/** 财务开票列表（E-593 一；E-628 金额改成可开票金额）：只摆 客户、项目 / 订单、可开票金额、开票状态 + 勾 / 取消已开票标记；行点不进详情（不给 行链接） */
function InvoicingView({ 行, 总数, 页, 每页, 能勾, 条件, 有开票金额列 = false, 去勾选 = false, 费用显, 算式, 能导核对表 = false, 导入核对表, 页名 = "开票", 开票申请, 页签 }: { /** 财务板块开着：本页嵌在「开票列表」页签里 */ 页签?: ReactNode; /** 财务板块开着、是财务：待开的开票申请 */ 开票申请?: ReactNode; 页名?: string; 行: 开票行[]; 总数: number; 页: number; 每页: number; 能勾: boolean; 条件: 条件; 有开票金额列?: boolean; 去勾选?: boolean; 费用显?: { 居间费: boolean; 其他费用: boolean }; /** 服务端按设置写好的算式（财务管理开着才有；1217A-196），没有就按居间费 / 其他费用开关自己拼 */ 算式?: string; /** 「财务管理」开着才摆「导出核对表」（T-0575） */ 能导核对表?: boolean; /** 「导入核对表」整块（T-0611），能导入的人才有 */ 导入核对表?: ReactNode }) {
  const 视图中 = useViewAs();
  // 去勾选（金额第二刀 D、F）：状态按已开票金额算、不给勾 / 取消；居间费 / 其他费用按开关摆（没传 = 都摆，和改前一样）
  const 居显 = 费用显?.居间费 ?? true;
  const 他显 = 费用显?.其他费用 ?? true;
  const 费用字 = 算式 ?? ["合同金额", ...(居显 ? ["居间费"] : []), ...(他显 ? ["其他费用"] : [])].join(" − ");
  const router = useRouter();
  const { message } = App.useApp();
  const { f, setF, apply, reset, 翻页, pending } = useUrlFilters<条件>("/invoicing", 条件, 每页, 页签 ? { tab: "开票" } : undefined);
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

  /** 标为已开票、取消已开票标记：都直接做，给撤销。别处刚做过（没变）不给撤销，免得撤掉别人的 */
  const 撤标 = async (r: 开票行) => {
    const res = await 勾开票列表(r.id, false);
    if (res.ok) router.refresh();
    return res;
  };
  /** 撤销取消：标记和原来谁、何时标的一起还原 */
  const 撤取消 = async (r: 开票行) => {
    const res = await 勾开票列表(r.id, true, true);
    if (res.ok) router.refresh();
    return res;
  };
  const 点 = async (r: 开票行) => {
    if (忙) return;
    set忙(r.id);
    try {
      const res = await 勾开票列表(r.id, !r.已开票);
      if (!res.ok) { message.error({ content: res.error, duration: 10 }); return; }
      router.refresh();
      if (!res.变了) return;
      if (r.已开票) showUndo({ 话: `已取消「${r.订单号}」的已开票标记`, 撤销: () => 撤取消(r) });
      else showUndo({ 话: `已把「${r.订单号}」标为已开票，${已开票撤回天数} 天内可取消`, 撤销: () => 撤标(r) });
    } finally { set忙(null); }
  };

  const [导着, set导着] = useState(false);
  const 导核对表 = async () => {
    if (导着) return;
    set导着(true);
    try {
      const r = await 导出核对表Action();
      if (!r.ok) { message.error({ content: r.error, duration: 10 }); return; }
      const { 写xlsx } = await import("@/lib/xlsx-write");
      const url = URL.createObjectURL(new Blob([写xlsx(r.表们) as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = r.文件名;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      message.success(`已导出全部 ${r.订单数.toLocaleString("en-US")} 笔订单（不按页面上的筛选）`);
    } catch (e) {
      message.error({ content: 出错原话(e, "导出没能完成，请重试"), duration: 10 });
    } finally { set导着(false); }
  };

  const 列们: 列<开票行>[] = [
    {
      key: "customer", title: "客户", dataIndex: "客户", 常驻: true, width: 200,
      render: (_: unknown, r) => (r.客户Id ? <RowLink href={`/customers/${r.客户Id}`} className="link-strong" title={r.客户}>{r.客户}</RowLink> : r.客户),
    },
    {
      key: "order", title: "项目 / 订单", dataIndex: "订单号", width: 220,
      // 空编号「NO.」整段不显示（兜底省略）
      render: (_: unknown, r) => (/^\s*NO\.?\s*$/i.test(r.订单号 ?? "") || !r.订单号?.trim() ? 空格 : <span>{r.订单号}</span>),
    },
    {
      key: "amount", title: <span title={`${费用字}；财务手改过的以手改值为准`}>可开票金额</span>, 列名: "可开票金额", dataIndex: "可开票金额", align: "right", width: 170,
      render: (_: unknown, r) => {
        if (r.可开票金额 == null) return 空格;
        const 空 = (n: number | null) => (n == null ? "—" : 金额(n, r.币种));
        const 公式 = r.按公式算 ?? null;
        const 自 = r.自定义费用 ?? [];
        const 明细 = `合同金额 ${空(r.合同金额)}${居显 ? `；居间费 ${空(r.居间费)}` : ""}${他显 ? `；其他费用 ${空(r.其他费用)}` : ""}${自.map((x) => `；${x.名称} ${金额(x.金额, x.币种)}${x.减了 ? "" : "（币种不同，没减）"}`).join("")}${r.已手改 ? `；按公式算 ${空(公式)}；财务手改过，以手改值为准` : ""}`;
        const 负 = r.可开票金额 < 0;
        return (
          <Popover trigger={["hover", "click"]} placement="bottomLeft" content={<div role="note">{明细.split("；").map((x) => <div key={x}>{x}</div>)}{!!r.费用币种不同 && <div>{币种不同话(r.费用币种不同)}</div>}{r.已手改 && <div>已手动改为 {金额(r.可开票金额, r.币种)}（原因见操作记录）</div>}{负 && <div className="inv-neg-hint">费用超过合同金额，请核对</div>}</div>}>
            <span role="button" tabIndex={0} className={负 ? "inv-tip inv-neg" : "inv-tip"} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.currentTarget.click(); } }}>
              {金额(r.可开票金额, r.币种)}{r.已手改 && <Tag color="orange">已手改</Tag>}{负 && <span className="inv-neg-hint">核对</span>}
            </span>
          </Popover>
        );
      },
    },
    // 已开票金额、开票%（金额第一刀·界面）：「财务管理」开着才有；原来的已开票勾选保留（12-22 那次再去）。空「—」、一行省略号（DataList 默认），开票% 分母空 / 0 显示「—」、超过 100% 照实
    ...(有开票金额列 ? [
      {
        key: "invoicedAmount", title: "已开票金额", 列名: "已开票金额", align: "right" as const, width: 150,
        render: (_: unknown, r: 开票行) => (r.开票?.已开票金额 == null ? 空格 : 金额(r.开票.已开票金额, r.开票.已开票币种)),
      },
      {
        key: "invoicedPct", title: <span data-tip="已开票金额 ÷ 可开票金额；可开票金额没有或不大于 0 时不算">开票%</span>, 列名: "开票%", align: "right" as const, width: 100,
        render: (_: unknown, r: 开票行) => (r.开票?.开票比 == null ? 空格 : 开票比字(r.开票.开票比)),
      },
    ] : []),
    {
      key: "state", title: "开票状态", dataIndex: "已开票", width: 去勾选 ? 190 : 110,
      render: (_: unknown, r) => (去勾选
        // 按已开票金额算：未开 / 部分 / 已开满 / 币种不同；旧勾过但没填金额的标出来，不静默丢
        ? <span>{r.开票态 === "full" ? <Tag color="green">{开票三态字.full}</Tag> : r.开票态 === "partial" ? <Tag color="blue">{开票三态字.partial}</Tag> : r.开票态 === "currency" ? <Tag color="orange">{开票三态字.currency}</Tag> : <Tag>{开票三态字.none}</Tag>}{r.原勾没填金额 && <Tag color="gold" data-testid="inv-legacy-tag">{原勾没填金额话}</Tag>}</span>
        : (r.已开票 ? <Tag color="green">已开票</Tag> : <Tag>未开票</Tag>)),
    },
    {
      key: "act", title: "操作", 常驻: true, fixed: "right", width: 270,
      render: (_: unknown, r) => {
        if (去勾选) return <Button size="small" type="text" className="inv-edit" disabled={!!忙} onClick={() => 开改(r)}>改可开票金额</Button>;
        if (!能勾 && !r.已开票) return <span title="需要系统管理员在设置里把你加进「可标已开票」名单">不能勾</span>;
        if (r.已开票) {
          return <Button size="small" disabled={!!r.取消不给 || 忙 === r.id} title={r.取消不给 ?? undefined} loading={忙 === r.id} onClick={() => void 点(r)}>取消已开票标记</Button>;
        }
        return (
          <>
            <Button size="small" className="inv-mark" loading={忙 === r.id} disabled={!!忙} onClick={() => void 点(r)}>标为已开票</Button>
            {" "}
            <Button size="small" type="text" className="inv-edit" disabled={!!忙} onClick={() => 开改(r)}>改可开票金额</Button>
          </>
        );
      },
    },
  ];

  const 有筛 = !!(f.keyword || f.status || f.createdFrom || f.createdTo);
  return (
    <div className="wmod-page wmod-ctl">
      <PageHead
        title={页名}
        subtitle="已成交的订单，只列客户、项目 / 订单、可开票金额、开票状态"
        extra={能导核对表 ? <>{导入核对表}<Button icon={<导出图标 />} loading={导着} onClick={() => void 导核对表()}>导出核对表</Button></> : undefined}
        titleAside={(
          <>
            {页签}
            <span className="inv-total">{总数.toLocaleString("en-US")} 笔订单</span>
            <Popover
              trigger={["hover", "click"]}
              placement="bottomLeft"
              content={<div role="note" className="inv-formula"><b>可开票金额口径</b><div>可开票金额 = {费用字}。</div><div>悬停任意金额可看明细；与实际不符可手改（要写原因，记进操作记录）。</div></div>}
            >
              <button type="button" className="inv-formula-pill">计算公式说明 <InfoCircleOutlined aria-hidden /></button>
            </Popover>
          </>
        )}
      />
      {开票申请}
      <DataList<开票行>
        页="invoicing"
        白底
        回来还原
        空库={总数 === 0 && !有筛}
        列={视图中 ? 列们.filter((c) => c.key !== "act") : 列们}
        手机卡={全列手机卡(视图中 ? 列们.filter((c) => c.key !== "act") : 列们, { 名: "customer" })}
        行={行}
        加载中={pending}
        空态={{ title: "还没有已成交的订单", hint: "有成交的订单后这里按开票状态列出，财务在这里勾已开票。" }}
        没对上={<FilterEmpty 话="没有符合条件的开票记录" 重置={reset} />}
        筛选={(
          <>
            <ListSearch className="inv-search" placeholder="搜索客户名 / 项目 / 订单" value={f.keyword} onChange={(v) => setF({ ...f, keyword: v })} onSearch={(v) => apply({ keyword: v })} />
            <FilterSelect aria-label="开票状态" showSearch={false} placeholder="全部开票状态" allowClear value={f.status || undefined} onChange={(v?: string) => apply({ status: v ?? "" })}
              options={去勾选 ? [{ value: "none", label: "未开" }, { value: "partial", label: "部分" }, { value: "full", label: "已开满" }, { value: "currency", label: "币种不同" }] : [{ value: "no", label: "未开票" }, { value: "yes", label: "已开票" }]} />
            <span className="inv-range"><CreatedRangeFilter from={f.createdFrom} to={f.createdTo} 改={(v) => apply(v)} /></span>
            <ResetFilters 显示={有筛} onClick={reset} />
          </>
        )}
        分页={{ 当前页: 页, 每页, 总数, 翻页 }}
      />
      <Modal
        rootClassName="inv-modal"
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
            <AmountInput className="inv-adjust-amt" aria-label="新的可开票金额" min={0} max={1e12} precision={2} currency={改.币种} placeholder="新的可开票金额，留空 = 恢复按公式算" value={新值} onChange={(v) => set新值(v)} />
            <Input.TextArea className="inv-adjust-ta" aria-label="手改原因" rows={3} maxLength={手改原因上限} placeholder="原因（必填），会记进操作记录" value={原因} onChange={(e) => set原因(e.target.value)} />
            {弹错 && <p role="alert" className="inv-adjust-err">{弹错}</p>}
          </>
        )}
      </Modal>
    </div>
  );
}

/** 看别人视角时收起写入钮（只读管理员同一套收法） */
export default 看别人时收(InvoicingView, { 能勾: false, 能导核对表: false, 导入核对表: undefined });
