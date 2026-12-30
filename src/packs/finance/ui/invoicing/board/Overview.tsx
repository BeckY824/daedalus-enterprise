"use client";

/** 财务页「总览」（T-1056）：上面合计，下面 客户 → 合同（项目）→ 付款阶段。按钮显不显只认读法回的标志 */
import { 真回车 } from "@/lib/enter-key";
import { useViewAs } from "@/components/ViewAsContext";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Input, Popover } from "antd";
import { DownOutlined, RightOutlined } from "@/components/icons";
import EmptyBlock, { FilterEmpty } from "@/components/EmptyBlock";
import ListSearch from "@/components/ListSearch";
import { useFormDraft } from "@/components/FormDraft";
import { 金额 } from "@/lib/currency";
import { 出错原话 } from "@/lib/stale-deploy";
import type { 财务总览数据, 总览单, 总览客户, 总览段, 三数, 额 } from "@/packs/finance/lib/board/board-sum";
import { 存销售订单号Action } from "@/packs/finance/ui/invoicing/board/order-no-actions";

const 一批 = 50;
const 订单号上限 = 50;
/** null = 没填金额，不当 0；空列表 = 0 */
const 额字 = (x: 额[] | null) => (x === null ? "没填金额" : x.length ? x.map((r) => 金额(r.金额, r.币种)).join(" + ") : 金额(0));
const 数们 = ["应收", "已收", "余额"] as const;

function 一栏({ 名, 数, 注 }: { 名: string; 数: 三数; 注?: string }) {
  return (
    <section className="fo-col" aria-label={名}>
      <h3>{名}</h3>
      <dl className="fo-nums">
        {数们.map((k) => <div key={k}><dt>{k}</dt><dd>{金额(数[k])}</dd></div>)}
      </dl>
      {注 && <div className="fo-sub">{注}</div>}
    </section>
  );
}

function OrderNoCell({ 单 }: { 单: 总览单 }) {
  const router = useRouter();
  const 看 = useViewAs();
  const [开, set开] = useState(false);
  const [号, set号] = useState("");
  /** 打开框那一刻页面上的旧号，存的时候带给服务端核 */
  const [看到的, set看到的] = useState("");
  const [错, set错] = useState<string | null>(null);
  const [忙, set忙] = useState(false);
  const 稿 = useFormDraft({ 键: 开 ? `销售订单号:${单.id}` : null, 开, 值: { 号 }, 带回: (v) => { if (v.号 !== undefined) set号(v.号); }, 紧凑: true });
  const 打开 = (v: boolean) => {
    if (v) { set号(单.订单号); set看到的(单.订单号); set错(null); }
    set开(v);
  };
  const 存 = async (新: string) => {
    if (忙) return;
    set忙(true); set错(null);
    try {
      const r = await 存销售订单号Action(单.id, 新, 看到的);
      if (r.ok) { 稿.存好了(); set开(false); }
      else { set错(r.error); set看到的(单.订单号); }
      router.refresh();
    } catch (e) { set错(出错原话(e, "没存上，再试一次")); } finally { set忙(false); }
  };
  const 确定 = () => {
    if (号.trim()) return void 存(号);
    if (单.订单号) set错("框是空的，原来的号没动；要清掉请点「清掉」");
    else set开(false);
  };
  if (!单.能填单号) return <span className="fo-name">{单.订单号 || 单.名}</span>;
  if (看) return <span className="fo-name">{单.订单号 || 单.名}{单.订单号 && <span className="fo-sub">{单.名}</span>}</span>;
  return (
    <span className="fo-name">
      <Popover
        open={开} onOpenChange={打开} trigger="click" placement="bottomLeft" destroyOnHidden
        content={
          <div className="fo-edit">
            <Input autoFocus value={号} maxLength={订单号上限} aria-label="销售订单号" placeholder="销售订单号" onChange={(e) => set号(e.target.value)} onPressEnter={(e) => 真回车(e) && 确定()} />
            {稿.提示}
            {错 && <div className="fo-err" role="alert">{错}</div>}
            <div className="fo-edit-foot">
              {单.订单号 && <Button type="link" size="small" danger disabled={忙} onClick={() => void 存("")}>清掉</Button>}
              <Button size="small" onClick={() => { 稿.存好了(); set开(false); }}>取消</Button>
              <Button size="small" type="primary" loading={忙} onClick={确定}>确定</Button>
            </div>
          </div>
        }
      >
        <button type="button" className="fo-no" aria-label={`填销售订单号：${单.名}`}>{单.订单号 || 单.名}</button>
      </Popover>
      {单.订单号 && <span className="fo-sub">{单.名}</span>}
    </span>
  );
}

function 段行({ 段 }: { 段: 总览段 }) {
  return (
    <li className="fo-stage">
      <span className="fo-ell">{段.归 ? `${段.归} · ` : ""}{段.名}</span>
      <span className="fo-r">{段.金额 === null ? "没填金额" : 金额(段.金额, 段.币种)}</span>
      <span className="fo-ell">{段.应收日}</span>
      <span className={段.手续费 ? undefined : "fo-ell"}>{段.手续费 ? `已到 ${金额((Math.round(段.已冲 * 100) - Math.round(段.手续费 * 100)) / 100, 段.币种)}，银行手续费 ${金额(段.手续费, 段.币种)}` : 段.到账 === "部分" ? `已到 ${金额(段.已冲, 段.币种)}` : 段.到账}</span>
      <span>{段.开票 ?? "—"}</span>
    </li>
  );
}

function 合同块({ 单 }: { 单: 总览单 }) {
  const 平 = 单.平台;
  return (
    <div className="fo-deal">
      <div className="fo-deal-head">
        <OrderNoCell 单={单} />
        {平 ? (
          <span className="fo-figs">
            <span>平台订单 {平.取消 ? (!平.取消.留下 ? "已取消" : 平.取消.留下.金额 ? `取消留下 ${额字([平.取消.留下])}` : "取消，约定一分不留") : 平.订单金额 ? 额字([平.订单金额]) : "没填金额"}</span>
            <span>{平.批 ?? "没进批次"}</span>
          </span>
        ) : (
          <span className="fo-figs">
            <span>应收 {单.算不出 ? "算不出" : 额字(单.应收)}</span>
            <span>已收 {额字(单.已收)}</span>
            {单.手续费 && <span>银行手续费 {额字(单.手续费)}</span>}
            {单.应收 !== null && !单.余额算不出 && <span>{单.余额折人民币 ? "余额折人民币" : "余额"} {额字(单.余额)}</span>}
            <span>已开票 {单.已开票.length ? 额字(单.已开票) : "—"}</span>
          </span>
        )}
      </div>
      {单.老 && <div className="fo-sub">启用后应收 {额字(单.老.启用后)} · 历史未核应收 {额字(单.老.历史未核)}</div>}
      {单.算不出 && <div className="fo-sub">减款用了别的币种，先改成合同币种；没算进合计</div>}
      {单.缺汇率.length > 0 && <div className="fo-sub">缺汇率（{单.缺汇率.join("、")}），没算进合计</div>}
      {单.段.length > 0 && <ul className="fo-stages" aria-label="付款阶段">{单.段.map((s) => <段行 key={s.id} 段={s} />)}</ul>}
    </div>
  );
}

function 客户块({ 客, 开, 切 }: { 客: 总览客户; 开: boolean; 切: () => void }) {
  return (
    <li className={开 ? "fo-cust fo-on" : "fo-cust"}>
      <button type="button" className="fo-cust-head" aria-expanded={开} onClick={切}>
        {开 ? <DownOutlined aria-hidden /> : <RightOutlined aria-hidden />}
        <span className="fo-cust-name">{客.名}</span>
        <span className="fo-figs">
          <span>应收 {金额(客.应收)}</span>
          <span>已收 {金额(客.已收)}</span>
          <span>余额 {金额(客.余额)}</span>
          {(客.平台订单.length > 0 || 客.平台取消) && <span>平台订单 {客.平台订单.length ? 额字(客.平台订单) : "已取消"}</span>}
          {客.没算进 > 0 && <span>{客.没算进} 单没算进</span>}
        </span>
      </button>
      {开 && <div className="fo-deals">{客.单.map((d) => <合同块 key={d.id} 单={d} />)}</div>}
    </li>
  );
}

export default function Overview({ 数据 }: { 数据: 财务总览数据 | null }) {
  const [词, set词] = useState("");
  const [开着, set开着] = useState<Record<string, boolean>>({});
  const [看几个, set看几个] = useState(一批);
  if (!数据) return null;
  if (!数据.客户.length) return <EmptyBlock title="还没有已签约的订单" />;

  const k = 词.trim().toLowerCase();
  const 中 = (s: string) => s.toLowerCase().includes(k);
  const 筛后 = !k ? 数据.客户 : 数据.客户.flatMap((c) => {
    if (中(c.名)) return [c];
    const 单 = c.单.filter((d) => 中(d.名) || 中(d.订单号));
    return 单.length ? [{ ...c, 单 }] : [];
  });
  // 只剩一个（或搜到没几个）就直接摊开，少点一下
  const 默认开 = 筛后.length === 1 || (!!k && 筛后.length <= 3);
  const 缺 = [数据.缺汇率单数 && `${数据.缺汇率单数} 单缺汇率`, 数据.没填单数 && `${数据.没填单数} 单没填金额`].filter(Boolean).join("、");
  const 算不出 = 数据.算不出单数 ? `${数据.算不出单数} 单算不出（减款用了别的币种）` : "";

  return (
    <div className="fo">
      <div className="fo-top">
        <一栏 名="启用后" 数={数据.启用后} 注={数据.平台待结算.length ? "余额不含平台待结算" : undefined} />
        <一栏 名="历史未核" 数={数据.历史未核} />
      </div>
      <dl className="fo-nums fo-extra">
        <div><dt>尾款未收</dt><dd>{金额(数据.尾款未收)}</dd></div>
        <div><dt>质保金未收</dt><dd>{金额(数据.质保金未收)}</dd></div>
        <div><dt>预收或待退</dt><dd>{金额(数据.预收)}</dd></div>
        <div><dt>汇率差</dt><dd>{金额(数据.汇率差)}</dd></div>
        <div><dt>平台待结算</dt><dd>{额字(数据.平台待结算)}</dd></div>
      </dl>
      {数据.原币.map((r) => <div key={r.币种} className="fo-sub">其中 {r.币种} 原币：应收 {金额(r.应收, r.币种)} · 已收 {金额(r.已收, r.币种)} · 余额 {金额(r.余额, r.币种)}{r.跨币 ? "（有别的币种到账的单，余额看人民币）" : ""}</div>)}
      {(缺 || 算不出) && <div className="fo-sub">还有 {[缺, 算不出].filter(Boolean).join("、")}没算进来</div>}

      <div className="list-bar fo-bar">
        <ListSearch value={词} onChange={(v) => { set词(v); set开着({}); }} onSearch={set词} placeholder="搜索客户 / 项目 / 订单号" />
      </div>
      {筛后.length === 0 ? <FilterEmpty 重置={() => set词("")} /> : (
        <ul className="fo-list">
          {筛后.slice(0, 看几个).map((c) => {
            const 开 = 开着[c.id] ?? 默认开;
            return <客户块 key={c.id} 客={c} 开={开} 切={() => set开着((x) => ({ ...x, [c.id]: !开 }))} />;
          })}
        </ul>
      )}
      {筛后.length > 看几个 && <Button type="link" onClick={() => set看几个((n) => n + 一批)}>再看 {Math.min(一批, 筛后.length - 看几个)} 个客户</Button>}
    </div>
  );
}
