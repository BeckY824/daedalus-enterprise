/**
 * 公海认领评级小标（T-1176）：带字的浅色小标「认领 A」，和客户级别那枚字母章分开；读屏念「认领评级 A」。悬停或点开一张小卡说分是怎么来的。
 * 只画服务端给了评级的行；开关关着、看不到全名、别业务线的，服务端不下发
 */
"use client";
import type { CSSProperties } from "react";
import { Popover, Tag } from "antd";
import FilterSelect from "@/components/FilterSelect";
import type { 级, 依据项 } from "@/lib/enterprise/pool-rating";

export type 评级展示 = { 级: 级; 分: number; 理由?: string; 依据: 依据项[]; 先核对: boolean };

export function 评级卡({ 评级 }: { 评级: 评级展示 }) {
  return (
    <div className="pool-rate-card">
      {评级.理由 && <div>{评级.理由}</div>}
      <div><b>{评级.分} 分</b>（满分 100）</div>
      {评级.依据.map((x, i) => (
        <div key={i}>{x.项}{x.项 === "封顶" ? "" : ` ${x.分} 分`}：{x.话}</div>
      ))}
      {评级.先核对 && <div>先核对：名字不全、号码和别人重复，或还没有跟进记录</div>}
      <div className="muted">只作参考</div>
    </div>
  );
}

/** 带理由：只有公海列表给；详情页头那一行不换行、超出就藏，摆整句会把「领取」挤没 */
export default function PoolRatingChip({ 评级, 带理由 }: { 评级?: 评级展示; 带理由?: boolean }) {
  if (!评级) return null;
  // 理由是算分时给的固定说法，不带金额、不引沟通原话；列表里最多两行，小卡第一行也写
  return (
    <>
    <Popover content={<评级卡 评级={评级} />} trigger={["hover", "click"]} placement="bottomLeft">
      <button type="button" aria-label={`认领评级 ${评级.级}`}
        className="pool-rate-btn"
        onClick={(e) => e.stopPropagation()}>
        <Tag className="u-tag-flush">认领 {评级.级}</Tag>
      </button>
    </Popover>
    {带理由 && 评级.理由 && <span className="pool-why muted">{评级.理由}</span>}
    </>
  );
}

/** 公海列表的「认领评级」筛选项 */
export const 认领评级筛选项 = (当前: string | undefined, 选: (v: string) => void) => ({
  键: "grade", 名: "认领评级", 宽: 126, 默认外露: false, 有值: !!当前,
  渲染: (style: CSSProperties) => (
    <FilterSelect style={style} aria-label="认领评级" placeholder="全部认领评级" allowClear popupMatchSelectWidth={false} value={当前 || undefined} onChange={(v?: string) => 选(v ?? "")} options={["A", "B", "C"].map((x) => ({ value: x, label: `认领 ${x}` }))} />
  ),
});
