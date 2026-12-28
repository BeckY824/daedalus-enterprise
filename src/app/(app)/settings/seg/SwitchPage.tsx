"use client";

import { Fragment, useState } from "react";
import { 开关of, type 开关键 } from "@/lib/enterprise/switch-table";
import { 默认开的规则, type 规则名 } from "@/lib/enterprise/rules-table";
import { 规则开关 } from "@/lib/enterprise/rule-switch-map";
import OrgRulesCard from "./OrgRules";
import FeatureSwitchesCard from "./FeatureSwitches";
import type { OrgCtx } from "./org-shared";
import { useDetailSwitches, type 明细源 } from "./DetailSwitches";

/** 「功能开关」页的分段。开关和规则组件还是原来那两个，这里只决定摆在哪一段（漏摆有用例兜着） */
export const 开关分段: readonly { 名: string; 规则: readonly 规则名[]; 开关: readonly 开关键[] }[] = [
  { 名: "成员与可见", 规则: ["按组织看客户", "字段权限", "共享确认"], 开关: ["coach_scope", "create_roles", "bulk_transfer", "onboarding_guide", "attach_usage"] },
  { 名: "线索", 规则: ["线索分配", "主动放弃", "市场复核", "超时自动转", "没联系上顺延", "免打扰", "周末白天计时", "退回前判断"], 开关: ["auto_assign", "lead_quota", "market_judge", "scan_detect", "repeat_sleep_assign", "dedup_trace_card", "stop_clock", "receive_calendar"] },
  { 名: "跟进与沟通", 规则: ["无意义沟通拦", "短句AI看意思", "WhatsApp要手机号"], 开关: ["prebrief_push", "script_library", "recording_star"] },
  { 名: "财务", 规则: [], 开关: ["finance_mgmt", "finance_board", "receipt_ocr", "contract_ocr", "multi_contract", "invoice_ocr", "payment_fx", "settle_pick", "settle_base_off"] },
  { 名: "公海与项目", 规则: [], 开关: ["pending_claim_remind", "pool_by_line", "pool_rating"] },
  { 名: "AI", 规则: [], 开关: ["paste_direct_write", "paste_confirm_first", "paste_autofill", "paste_autoadvance"] },
  { 名: "飞书", 规则: [], 开关: ["feishu_inbound", "feishu_notice_card"] },
];

type 筛 = "全部" | "开着" | "关着" | "和默认不同";

export default function SwitchPage({ ctx, 明细 }: { ctx: OrgCtx; 明细?: 明细源 }) {
  const { value, 不设配额 } = ctx;
  const [筛, set筛] = useState<筛>("全部");
  const 功能 = value.功能开关 as Partial<Record<开关键, boolean>> | null | undefined;
  const 规则态 = (n: 规则名) => ({ 开: !!value.规则开着[n], 默认: (开关of[规则开关[n]]?.默认 ?? 默认开的规则.includes(n)) as boolean });
  const 功能态 = (k: 开关键) => ({ 开: !!功能?.[k], 默认: !!开关of[k].默认 });
  const 中 = (x: { 开: boolean; 默认: boolean }, f: 筛) => f === "全部" || (f === "开着" ? x.开 : f === "关着" ? !x.开 : x.开 !== x.默认);
  // 「不设配额」跟在「线索分配」下面，那条开着才出；它自己不合筛选时不跟着出
  const 不设 = value.规则开着.线索分配 && value.线索不设配额 != null ? { 开: 不设配额, 默认: !!开关of.no_quota.默认 } : null;
  // 明细留在原段的那几颗（节点推进、超时回收、飞书推送……）：同一套控件和保存动作
  const { 行们, 提示, 同步错 } = useDetailSwitches(ctx.能改, 明细);
  const 全部态 = 开关分段.flatMap((g) => [...g.规则.map(规则态), ...(功能 ? g.开关.map(功能态) : [])]).concat(不设 ? [不设] : [], 行们);
  const 段们 = 开关分段
    .map((g) => ({ 名: g.名, 规则: g.规则.filter((n) => 中(规则态(n), 筛) || (n === "线索分配" && !!不设 && 中(不设, 筛))), 开关: 功能 ? g.开关.filter((k) => 中(功能态(k), 筛)) : [], 明细行: 行们.filter((x) => x.段 === g.名 && 中(x, 筛)) }))
    .filter((g) => g.规则.length || g.开关.length || g.明细行.length || (g.名 === "飞书" && !!同步错));
  return (
    <div className="sw-page" data-testid="switch-page">
      <div className="sw-chips" role="group" aria-label="筛选开关">
        {(["全部", "开着", "关着", "和默认不同"] as const).map((f) => (
          <button key={f} type="button" className="sw-chip" aria-pressed={筛 === f} onClick={() => set筛(f)}>{f} {全部态.filter((x) => 中(x, f)).length}</button>
        ))}
      </div>
      {段们.length === 0 && <p className="muted">没有匹配的开关</p>}
      {段们.map((g) => (
        <section key={g.名} className="sw-group" data-sw-group={g.名}>
          <h3>{g.名}</h3>
          <div className="sw-rows">
            {g.规则.length > 0 && <OrgRulesCard ctx={ctx} 只={g.规则} 裸 只拨 不摆不设={!不设 || !中(不设, 筛)} />}
            {g.开关.length > 0 && <FeatureSwitchesCard ctx={ctx} 只={g.开关} 裸 只拨 />}
            {g.明细行.length > 0 && <div className="org-rules">{g.明细行.map((x) => <Fragment key={x.id}>{x.节点}</Fragment>)}</div>}
            {/* 通讯录读不到：同步那几行出不来，原因和原卡同一句 */}
            {g.名 === "飞书" && 同步错 && <p className="muted">{同步错}</p>}
          </div>
        </section>
      ))}
      {提示}
    </div>
  );
}
