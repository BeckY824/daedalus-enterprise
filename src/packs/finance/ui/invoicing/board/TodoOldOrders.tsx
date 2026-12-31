"use client";
/** 财务待办「老订单提成待定」（T-1488）：单个或勾多个选线下已结清 / 系统算；结果报在原处。勾选只算本页 */
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Checkbox, Pagination } from "antd";
import { useConsequence } from "@/components/ConsequenceDialog";
import { LinkPending } from "@/components/NavProgress";
import { 金额 } from "@/lib/currency";
import { 给人看的错 } from "@/lib/action-error";
import { 没说原因 } from "@/lib/confirm-result";
import { 连着才刷新 } from "@/lib/refresh-online";
import type { 批量一条, 老订单提成, 老订单行 } from "@/packs/finance/lib/board/pending-judge";
import { 批量判项目提成待判定, 读老订单提成待定Action } from "@/packs/finance/ui/invoicing/board/pending-judge-actions";

type 选择 = "线下" | "系统算";
type 回报 = { 错?: string; 结果: (批量一条 & { 名: string })[] };
const 叫 = { 线下: "线下已结清", 系统算: "系统算" } as const;
const 名of = (x: 老订单行) => `${x.客户 ?? "—"} · ${x.项目}`;

/** 确认框里的话；后果和项目页提成卡同一套 */
const 确认话 = (n: number, 选: 选择) => ({
  题: 选 === "线下" ? `把这 ${n} 单记为提成已线下结清？` : `这 ${n} 单按系统规则算提成？`,
  后果: [
    { 标: "之后", 级: "警" as const, 话: 选 === "线下" ? "确认后不在系统计提" : "结算已确认、底价已填的，当场固定；没齐的，补齐后再固定；导入的老单不计提成" },
    { 标: "通知", 级: "常" as const, 话: "选完通知负责人和直属上级" },
    { 标: "选错", 级: "常" as const, 话: 选 === "线下" ? "找系统管理员在项目的提成卡上「撤销标记」，撤销后按系统规则计提" : "提成还没固定的，可以找系统管理员改标线下已结清；已经固定的，要系统管理员先撤销结算确认再改标，只改金额由总管理员「更正」" },
  ],
});

export default function TodoOldOrders({ 数据 }: { 数据: 老订单提成 }) {
  const router = useRouter();
  const [别页, set别页] = useState<老订单提成 | null>(null);
  const [勾的, set勾的] = useState<string[]>([]);
  const [办掉, set办掉] = useState<string[]>([]);
  const [忙, set忙] = useState(false);
  const [报, set报] = useState<回报 | null>(null);
  const [问后果, 后果框] = useConsequence();
  const 这页 = 别页 ?? 数据;
  // 看别人视角：首页下发的行全不能办，翻出来的页跟着收
  const 只看 = 数据.行.length > 0 && 数据.行.every((x) => !x.能办);
  const 行们 = 这页.行.filter((x) => !办掉.includes(x.id));
  const 总数 = 数据.总数 - 数据.行.filter((x) => 办掉.includes(x.id)).length;
  const 能勾 = 只看 ? [] : 行们.filter((x) => x.能办);
  const 选了 = 能勾.filter((x) => 勾的.includes(x.id));

  const 翻到 = async (页: number) => {
    set忙(true);
    try {
      const r = 页 === 1 ? null : await 读老订单提成待定Action(页);
      set别页(r && r.页 > 1 ? r : null);
      set勾的([]);
      set报(null);
    } catch (e) {
      set报({ 错: 给人看的错(e, 没说原因, "读取"), 结果: [] });
    }
    set忙(false);
  };

  const 办 = async (们: 老订单行[], 选: 选择) => {
    set忙(true);
    set报(null);
    let 抛: unknown;
    try {
      const r = await 批量判项目提成待判定(们.map((x) => x.id), 选);
      if (!r.ok) set报({ 错: r.error, 结果: [] });
      else {
        const 名 = new Map(们.map((x) => [x.id, 名of(x)]));
        set报({ 结果: r.结果.map((y) => ({ ...y, 名: 名.get(y.id) ?? "—" })) });
        const 走 = r.结果.filter((y) => y.结果 !== "失败").map((y) => y.id);
        set办掉((a) => [...a, ...走]);
        set勾的((a) => a.filter((i) => !走.includes(i)));
        if (别页) {
          const 新 = await 读老订单提成待定Action(别页.页);
          set别页(新 && 新.页 > 1 ? 新 : null);
        }
      }
    } catch (e) {
      抛 = e;
      set报({ 错: 给人看的错(e, 没说原因, "保存"), 结果: [] });
    }
    set忙(false);
    连着才刷新(router, 抛);
  };
  const 问 = (们: 老订单行[], 选: 选择) => void 问后果({ ...确认话(们.length, 选), 是: 叫[选], 否: "再想想", 危: false, 做: () => 办(们, 选) });

  if (总数 <= 0 && !报) return null;
  const 的 = (k: 批量一条["结果"]) => 报?.结果.filter((x) => x.结果 === k) ?? [];
  return (
    <section className="ftd-sec" id="ftd-老订单" aria-label="老订单提成待定" data-testid="ftd-老订单">
      <div className="ftd-head">
        <h2>老订单提成待定（{总数}）</h2>
        {能勾.length > 0 && (
          <Checkbox disabled={忙} checked={选了.length === 能勾.length} indeterminate={选了.length > 0 && 选了.length < 能勾.length}
            onChange={(e) => set勾的(e.target.checked ? 能勾.map((x) => x.id) : [])}>选本页全部</Checkbox>
        )}
        {总数 > 这页.每页 && !只看 && <span className="ftd-sub">只勾本页，翻页后重新勾</span>}
      </div>
      {报 && (
        <div className="ftd-done" role="status" data-testid="ftd-old-result">
          {报.错 && <div className="ftd-err">{报.错}</div>}
          {的("成了").length > 0 && <div>成了 {的("成了").length} 单</div>}
          {([["没固定", "选好了、提成没固定"], ["已经选过", "已经选过"], ["失败", "失败"]] as const).map(([k, 题]) => 的(k).length > 0 && (
            <div key={k} className={k === "失败" ? "ftd-err" : undefined}>
              <div>{题} {的(k).length} 单</div>
              {k !== "已经选过" && <ul className="ftd-picks">{的(k).map((x) => <li key={x.id}>{x.名}：{x.说明}</li>)}</ul>}
            </div>
          ))}
        </div>
      )}
      <ul className="ftd-list">
        {行们.map((x) => {
          const 短话 = x.会固定 ? "选系统算会当场固定" : `选系统算暂不固定：${x.差什么.join("；") || "还缺条件"}`;
          return (
            <li key={x.id} className={`ftd-row ftd-old${勾的.includes(x.id) ? " on" : ""}`} data-testid="ftd-row" data-id={x.id}>
              <span className="ftd-pick">{能勾.includes(x) && <Checkbox aria-label={`勾选 ${x.项目}`} disabled={忙} checked={勾的.includes(x.id)}
                onChange={(e) => set勾的((a) => (e.target.checked ? [...a, x.id] : a.filter((i) => i !== x.id)))} />}</span>
              <span className="ftd-main">
                <span className="ftd-name" data-tip={名of(x)}>{名of(x)}</span>
                <span className="ftd-sub ftd-wrap">签约 {x.签约日 ?? "没填"} · {短话}</span>
              </span>
              <span className={x.金额 == null || !x.币种 ? "ftd-money muted" : "ftd-money"}>{x.金额 == null || !x.币种 ? "—" : 金额(x.金额, x.币种)}</span>
              <span className="ftd-who">{x.提人 ?? "—"}</span>
              <span className="ftd-days">结清 {x.天} 天</span>
              <span className="ftd-acts">
                {!只看 && x.能办 && (
                  <>
                    <Button size="small" disabled={忙} onClick={() => 问([x], "线下")}>线下已结清</Button>
                    <Button size="small" disabled={忙} onClick={() => 问([x], "系统算")}>系统算</Button>
                  </>
                )}
                {x.链 && <Link href={x.链}>打开<LinkPending /></Link>}
              </span>
            </li>
          );
        })}
      </ul>
      {总数 > 这页.每页 && <Pagination size="small" current={这页.页} pageSize={这页.每页} total={总数} showSizeChanger={false} disabled={忙} onChange={(p) => void 翻到(p)} />}
      {选了.length > 0 && (
        <div className="ftd-bar" data-testid="ftd-old-bar">
          <span>已选 {选了.length} 单</span>
          <Button size="small" loading={忙} onClick={() => 问(选了, "线下")}>线下已结清</Button>
          <Button size="small" type="primary" disabled={忙} onClick={() => 问(选了, "系统算")}>系统算</Button>
        </div>
      )}
      {后果框}
    </section>
  );
}
