"use client";

import { CloseOutlined } from "@/components/icons";
import { useState, type ReactNode } from "react";
import { Button } from "antd";
import AmountInput from "@/components/AmountInput";
import RateInput from "@/app/(app)/settings/seg/RateInput";
import { 比例格问题, type 比例格 } from "@/lib/project-core/rate-input";
import { 溢价分档问题, 算分档溢价, type 溢价档 } from "@/packs/finance/lib/commission";
import { 结算底价名 } from "@/lib/project-core/settle-names";

/** 正在填的一档：起点没填 = null、认不出 = NaN；比例同 RateInput（错的留原文） */
export type 档草稿 = { 起: number | null; 比例: 比例格 };
const 字 = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const 默认算例 = 120000;

/** 还不能存的原因；都对 = null */
export function 档草稿问题(档: readonly 档草稿[]): string | null {
  for (const [i, x] of 档.entries()) {
    if (x.起 === null || Number.isNaN(x.起)) return `第 ${i + 1} 档的起点要填一个数`;
    const 错 = x.比例 === null ? `第 ${i + 1} 档的比例要填` : 比例格问题(x.比例, `第 ${i + 1} 档的比例`);
    if (错) return 错;
  }
  return 溢价分档问题(档);
}

/**
 * 溢价按金额分档的表（T-0698，设计稿 E-1518）：第一行底价部分，往下每行「比底价多 X 元起，这部分按 Y%」，档数不限；下面实时算例。
 * 底价比例那一格由外面给（和不分档时同一格）
 */
export default function PerUserTiers({ 名, 档, 改, 改回一个, 底价格, 底价说明, 能改, 碰了 }: {
  名: string; 档: 档草稿[]; 改: (v: 档草稿[]) => void; 改回一个: () => void; 底价格: ReactNode; 底价说明: string; 能改: boolean; /** 离开过一格：外面的红字从灰变红 */ 碰了: () => void;
}) {
  const [算例, set算例] = useState<number | null>(默认算例);
  const 错 = 档草稿问题(档);
  const 改一档 = (i: number, v: Partial<档草稿>) => 改(档.map((x, k) => (k === i ? { ...x, ...v } : x)));
  const 算 = !错 && 算例 != null && 算例 > 0 ? 算分档溢价(算例, 档 as 溢价档[], 1) : null;
  const 范围 = (i: number) => {
    const 下 = 档[i].起, 上 = 档[i + 1]?.起;
    if (下 == null || Number.isNaN(下)) return "";
    return 上 == null || Number.isNaN(上) ? `${字(下)} 以上` : `${字(下)} – ${字(上)}`;
  };
  const 加 = () => { const 末 = 档[档.length - 1].起; 改([...档, { 起: 末 != null && Number.isFinite(末) ? 末 + 100000 : null, 比例: null }]); };
  return (
    <div className="pu-tiers" onBlur={碰了} data-testid="premium-tiers">
      <div className="pu-tier"><span className="pu-tier-k">底价部分</span><span>{结算底价名}全部</span><span className="pu-inline">按 {底价格}</span><span className="pu-muted">{底价说明}</span></div>
      {档.map((x, i) => (
        <div key={i} className="pu-tier">
          <span className="pu-tier-k">溢价 第 {i + 1} 档</span>
          {i === 0 ? <span>比底价多 0 元起</span> : (
            <span className="pu-inline">比底价多
              <AmountInput data-set-id="project.commission.person_tier_from" aria-label={`${名} 第 ${i + 1} 档起点`} className="pu-w150" precision={2} disabled={!能改} currency="CNY" value={x.起} onChange={(v) => 改一档(i, { 起: v })} />
              元起
            </span>
          )}
          <span className="pu-inline">这部分按
            <RateInput data-set-id="project.commission.person_tier_rate" aria-label={`${名} 第 ${i + 1} 档比例`} className="pu-w120" disabled={!能改} value={x.比例} 改={(v) => 改一档(i, { 比例: v })} />
          </span>
          <span className="pu-muted">{范围(i)}</span>
          {i > 0 && 能改 && <Button data-set-id="project.commission.person_tier_del" type="link" size="small" aria-label={`删除${名}第 ${i + 1} 档`} onClick={() => 改(档.filter((_, k) => k !== i))}><CloseOutlined aria-hidden /></Button>}
        </div>
      ))}
      {能改 && (
        <div className="pu-tier">
          <Button data-set-id="project.commission.person_tier_add" type="link" size="small" onClick={加}>＋ 加一档</Button>
          <Button data-set-id="project.commission.person_tier_off" type="link" size="small" onClick={改回一个}>改回一个比例</Button>
          <span className="pu-muted">档数不限；起点要一档比一档大；外币项目按赢单日汇率折成人民币再比</span>
        </div>
      )}
      <div className="pu-calc">
        <span className="pu-inline">算例：溢价
          <AmountInput data-set-id="project.commission.person_tier_calc" aria-label={`${名} 算例溢价`} className="pu-w150" min={0} precision={2} currency="CNY" value={算例} onChange={set算例} />
          元
        </span>
        {!算 ? <div className="pu-muted">{错 ? "填好各档后出算例" : "填一个溢价金额"}</div> : (
          <>
            {算.明细.map((x) => <div key={x.档} className="pu-calc-ln"><span>第 {x.档} 档</span><span>{x.档 === 1 ? "前" : "其中"} {字(x.金额)} × {x.比例}%</span><span>= {字(x.提成)}</span></div>)}
            <div className="pu-calc-ln pu-calc-tot"><span>溢价提成</span><span>= {字(算.溢价提成)}</span></div>
          </>
        )}
      </div>
    </div>
  );
}
