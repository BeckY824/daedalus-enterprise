"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import OrgRulesCard, { 不设配额行 } from "./OrgRules";
import FeatureSwitchesCard from "./FeatureSwitches";
import LeadAssignSeg, { 市场成员说明 } from "./LeadAssignSeg";
import OrphanReviewerCard from "./OrphanReviewer";
import type { OrgCtx } from "./org-shared";

/** 别处拼进来的两块：分配方式·谁能用（下拉选项的数据）、公司放假日 */
export type 线索插槽 = { 分配方式?: ReactNode; 节假日?: ReactNode };

function 步({ 号, 题, children }: { 号: number; 题: string; children: ReactNode }) {
  return (
    <section className="lead-step" data-step={号}>
      <h3 className="set-sub-h">{"①②③④⑤"[号 - 1]} {题}</h3>
      {children}
    </section>
  );
}

/** 线索分配一段排成一条线（T-1090，整合方案-1207c 3c）：只动摆放，开关、卡片、保存动作都是原来那些 */
export default function LeadSteps({ ctx, 分配方式, 节假日 }: { ctx: OrgCtx } & 线索插槽) {
  const { value, 只看 } = ctx;
  return (
    <div className="lead-steps" data-testid="lead-steps">
      {只看}
      <OrgRulesCard ctx={ctx} 裸 不摆不设 只={["线索分配"]} />
      <步 号={1} 题="线索进来">
        <FeatureSwitchesCard ctx={ctx} 裸 只={["market_judge", "scan_detect", "repeat_sleep_assign", "create_roles", "dedup_trace_card"]} />
        <OrgRulesCard ctx={ctx} 裸 只={["市场复核"]} />
        <OrphanReviewerCard ctx={ctx} />
        <市场成员说明 ctx={ctx} />
      </步>
      <步 号={2} 题="分给谁">
        <LeadAssignSeg ctx={ctx} />
      </步>
      <步 号={3} 题="怎么轮">
        {value.规则开着.线索分配 && value.线索不设配额 != null && <不设配额行 ctx={ctx} />}
        <FeatureSwitchesCard ctx={ctx} 裸 只={["auto_assign", "lead_quota"]} />
        {分配方式}
      </步>
      <步 号={4} 题="没跟进怎么收回">
        <OrgRulesCard ctx={ctx} 裸 只={["超时自动转", "没联系上顺延", "退回前判断", "主动放弃"]} />
        <p className="muted">客户回收、项目超时回收、持有上限在「项目与公海 › 公海与回收」。<Link href="/settings?tab=recycle">去看</Link></p>
      </步>
      <步 号={5} 题="夜里和节假日">
        <OrgRulesCard ctx={ctx} 裸 只={["免打扰", "周末白天计时"]} />
        <FeatureSwitchesCard ctx={ctx} 裸 只={["stop_clock", "receive_calendar"]} />
        {节假日}
      </步>
    </div>
  );
}
