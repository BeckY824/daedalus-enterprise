"use client";
/**
 * 财务放行框（T-1056）：项目页发货卡和财务页待办共用。摆款数 → 同意 / 款没到同意先发 / 不同意。
 * version 带页面上看到的那一版（单.版本）；系统判不了款齐时点同意先问一句，确认了才带 confirmUnjudged
 */
import { 看别人时收 } from "@/components/ViewAsContext";
import { useEffect, useState } from "react";
import { useBusyRefresh } from "@/lib/busy-refresh";
import { Button, Input, Segmented, Select } from "antd";
import AmountInput, { 金额认不出 } from "@/components/AmountInput";
import { useConsequence } from "@/components/ConsequenceDialog";
import { useFormDraft } from "@/components/FormDraft";
import { 给人看的错 } from "@/lib/action-error";
import { 没说原因 } from "@/lib/confirm-result";
import { 币种选项, 金额 } from "@/lib/currency";
import type { 放行数 } from "@/packs/finance/lib/board/shipment-db";
import { 放行摆数动作, 放行发货动作 } from "@/packs/finance/ui/projects/id/finance/shipment-actions";

const 三选 = [{ value: "同意", label: "同意" }, { value: "先发", label: "款没到同意先发" }, { value: "不同意", label: "不同意" }];

/** 名目和金额整个不拆行（不从币种符号后面断） */
const 钱 = (名: string, n: number | null, c: string) => <span className="ship-num">{名} {n === null ? "—" : 金额(n, c)}</span>;

function ShipRelease({ projectId, 单, 数: 给的数, 追款人们, 默认追款人, 默认币, onError, 只看 }: {
  只看?: boolean;
  projectId: string;
  单: { id: string; 版本: string };
  /** 不给就自己取 */
  数?: 放行数 | null;
  追款人们: { id: string; name: string }[];
  默认追款人: string;
  默认币: string;
  /** 给了就由外面摆出错的话（单子处理完这个框会收走） */
  onError?: (error: string | null) => void;
}) {
  const [取的, set取的] = useState<放行数 | null>(null);
  const [错, set错] = useState<string | null>(null);
  const [忙, set忙, 刷新] = useBusyRefresh(false);
  const [问, 问框] = useConsequence();
  const [草, set草] = useState({ verdict: "同意", reason: "", owedAmount: null as number | null, owedCurrency: 默认币, promisedDay: "", chasedById: 默认追款人 });
  const 稿 = useFormDraft({ 键: `发货放行:${单.id}`, 值: 草, 带回: (v) => set草((d) => ({ ...d, ...v })) });
  const 数 = 给的数 === undefined ? 取的 : 给的数;
  useEffect(() => {
    if (给的数 === undefined) 放行摆数动作(projectId).then(set取的, () => set取的(null));
  }, [给的数, projectId, 单.版本]);

  const 说 = (e: string | null) => (onError ?? set错)(e);
  const 改 = (补: Partial<typeof 草>) => { 说(null); set草((d) => ({ ...d, ...补 })); };
  const 发 = async (确认?: boolean) => {
    set忙(true);
    try {
      const r = await 放行发货动作(projectId, 单.id, {
        version: 单.版本, verdict: 草.verdict, reason: 草.verdict === "不同意" ? 草.reason : "",
        ...(草.verdict === "先发" ? { owedAmount: 草.owedAmount, owedCurrency: 草.owedCurrency, promisedDay: 草.promisedDay, chasedById: 草.chasedById } : {}),
        ...(确认 ? { confirmUnjudged: true } : {}),
      });
      说(r.ok ? null : r.error);
      if (r.ok) 稿.存好了();
      刷新();
      return r;
    } catch (e) {
      const error = 给人看的错(e, 没说原因, "保存");
      说(error);
      return { ok: false as const, error };
    } finally {
      set忙(false);
    }
  };
  const 点 = () => {
    if (草.verdict !== "同意" || 数?.款齐 === true || 数?.款齐 === false) return void 发();
    void 问({ 题: "系统判不了款齐，看过款项确认同意？", 后果: 数?.不自动判 ? [{ 标: "原因", 话: 数.不自动判 }] : [], 是: "确认同意", 做: () => 发(true) });
  };

  return (
    <div className="ship-release" data-testid="ship-release">
      {数?.按币.map((x) => (
        <div key={x.币种} className="ship-line" data-testid="ship-release-money">
          {x.发货前应收 === null
            ? <>{钱("合同总额", x.合同总额, x.币种)} · {钱("已收", x.已收, x.币种)}</>
            : <>{钱("发货前应收", x.发货前应收, x.币种)} · {钱("已收", x.已收, x.币种)}{x.手续费 ? <> · {钱("银行手续费", x.手续费, x.币种)}</> : null} · {钱("还差", x.还差, x.币种)}</>}
        </div>
      ))}
      {数?.不自动判 && <div className="muted ship-line">不自动判：{数.不自动判}</div>}
      {数?.提示 && <div className="muted ship-line">{数.提示}</div>}
      {!只看 && <div className="fin-ask-form">
        {稿.提示}
        <Segmented aria-label="放行结论" options={三选} value={草.verdict} onChange={(v) => 改({ verdict: String(v) })} />
        {草.verdict === "先发" && (
          <>
            <label className="fin-date">欠多少<AmountInput 原因在格下 aria-label="欠多少" placeholder="欠多少" min={0.01} precision={2} className="fin-wide" currency={草.owedCurrency} value={草.owedAmount} onChange={(v) => 改({ owedAmount: v })} /></label>
            <Select aria-label="欠款币种" showSearch optionFilterProp="label" value={草.owedCurrency} options={币种选项()} onChange={(v: string) => 改({ owedCurrency: v })} />
            <label className="fin-date">哪天付<Input type="date" aria-label="哪天付" value={草.promisedDay} onChange={(e) => 改({ promisedDay: e.target.value })} /></label>
            <label className="fin-date">谁追<Select aria-label="谁追" showSearch optionFilterProp="label" value={草.chasedById} options={追款人们.map((u) => ({ value: u.id, label: u.name }))} onChange={(v: string) => 改({ chasedById: v })} /></label>
          </>
        )}
        {草.verdict === "不同意" && <Input.TextArea aria-label="不同意的原因" placeholder="原因" maxLength={200} autoSize={{ minRows: 2, maxRows: 5 }} value={草.reason} onChange={(e) => 改({ reason: e.target.value })} />}
        <div>
          <Button type="primary" loading={忙} disabled={金额认不出(草.owedAmount) && 草.verdict === "先发"} onClick={点}>{草.verdict === "不同意" ? "提交不同意" : "同意发货"}</Button>
        </div>
      </div>}
      {!onError && 错 && <div role="alert" className="fin-err">{错}</div>}
      {问框}
    </div>
  );
}

/** 看别人视角时收起写入钮，看的内容不变 */
export default 看别人时收(ShipRelease, { 只看: true });
