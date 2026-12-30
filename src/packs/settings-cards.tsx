"use client";
/** 装配层：设置页上财务、教练、飞书的卡（解耦，T-1707）。薄壳在模块顶层建好，切页签不重新挂载；没装渲染为空；顶层不许调装着 */
import type { ComponentProps } from "react";
import { 装着 } from "./installed";
import FinanceRatesTab from "@/packs/finance/ui/settings/FinanceRatesTab";
import InvoiceMarkersCard from "@/packs/finance/ui/settings/seg/InvoiceMarkers";
import FinancePeopleCard from "@/packs/finance/ui/settings/seg/FinancePeople";
import FinanceGateMode from "@/packs/finance/ui/settings/seg/FinanceGateMode";
import ImportUnfixed from "@/packs/finance/ui/settings/ImportUnfixed";
import RatesCard from "@/packs/finance/ui/settings/seg/Rates";
import PerUserRatesCard from "@/packs/finance/ui/settings/seg/PerUserRates";
import RecordingStarCard from "@/packs/coach/ui/settings/RecordingStarCard";
import PlaybookReviewersCard from "@/packs/coach/ui/settings/PlaybookReviewersCard";
import CoachDeskCard from "@/packs/coach/ui/settings/CoachDeskCard";
import SkillScoreCard from "@/packs/coach/ui/settings/SkillScoreCard";
import FeishuConnectCard from "@/packs/feishu/ui/settings/FeishuConnectCard";
import FeishuPushSwitch from "@/packs/feishu/ui/settings/FeishuPushSwitch";
import FeeAlgoCard from "@/packs/finance/ui/components/FeeAlgoCard";
import type { 包名 } from "@/lib/pack-slots";

export type { 财务提成比例 } from "@/packs/finance/ui/settings/FinanceRatesTab";
export type { 指定人卡数据 } from "@/packs/finance/ui/settings/seg/FinancePeople";
export type { 费用设置数据 } from "@/packs/finance/lib/fee-settings";
export type { 设置页拦法 } from "@/packs/finance/lib/board/settings";
export type { 三套提成比例, 提成范围, 按人提成比例 } from "@/packs/finance/lib/commission";
export type { 公式设置 } from "@/packs/finance/lib/commission-formula-words";

export function 设置卡口of(装: (包: 包名) => boolean = 装着) {
  return {
    FinanceRatesTab: function FinanceRatesTab壳(props: ComponentProps<typeof FinanceRatesTab>) {
      return 装("财务") ? <FinanceRatesTab {...props} /> : null;
    },
    FeeAlgoCard: function FeeAlgoCard壳(props: ComponentProps<typeof FeeAlgoCard>) {
      return 装("财务") ? <FeeAlgoCard {...props} /> : null;
    },
    InvoiceMarkersCard: function InvoiceMarkersCard壳(props: ComponentProps<typeof InvoiceMarkersCard>) {
      return 装("财务") ? <InvoiceMarkersCard {...props} /> : null;
    },
    FinancePeopleCard: function FinancePeopleCard壳(props: ComponentProps<typeof FinancePeopleCard>) {
      return 装("财务") ? <FinancePeopleCard {...props} /> : null;
    },
    FinanceGateMode: function FinanceGateMode壳(props: ComponentProps<typeof FinanceGateMode>) {
      return 装("财务") ? <FinanceGateMode {...props} /> : null;
    },
    ImportUnfixed: function ImportUnfixed壳(props: ComponentProps<typeof ImportUnfixed>) {
      return 装("财务") ? <ImportUnfixed {...props} /> : null;
    },
    RatesCard: function RatesCard壳(props: ComponentProps<typeof RatesCard>) {
      return 装("财务") ? <RatesCard {...props} /> : null;
    },
    PerUserRatesCard: function PerUserRatesCard壳(props: ComponentProps<typeof PerUserRatesCard>) {
      return 装("财务") ? <PerUserRatesCard {...props} /> : null;
    },
    RecordingStarCard: function RecordingStarCard壳() {
      return 装("教练") ? <RecordingStarCard /> : null;
    },
    PlaybookReviewersCard: function PlaybookReviewersCard壳() {
      return 装("教练") ? <PlaybookReviewersCard /> : null;
    },
    CoachDeskCard: function CoachDeskCard壳() {
      return 装("教练") ? <CoachDeskCard /> : null;
    },
    SkillScoreCard: function SkillScoreCard壳() {
      return 装("教练") ? <SkillScoreCard /> : null;
    },
    FeishuConnectCard: function FeishuConnectCard壳(props: ComponentProps<typeof FeishuConnectCard>) {
      return 装("飞书") ? <FeishuConnectCard {...props} /> : null;
    },
    FeishuPushSwitch: function FeishuPushSwitch壳(props: ComponentProps<typeof FeishuPushSwitch>) {
      return 装("飞书") ? <FeishuPushSwitch {...props} /> : null;
    },
  };
}
export const 设置卡口 = 设置卡口of();
