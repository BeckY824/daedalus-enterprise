/**
 * c2 现值的开关（T-0591）：只抄键和开关值，不带任何名单、客户信息。c2 上改了开关，改这一份，用它的用例跟着变。
 *   - 动可见范围的三个：对拍用例（ent-scope-parity）只开这三个（按组织看客户、教练范围、只看某人它自己配名单）；
 *   - 全部：旅程用例（ent-c2-journeys）用。飞书推送、飞书入站往外发请求，不开；
 *   - 必填：c2 导出里只有每个节点几项，没有是哪几项；这里用代码里的 建议必填 顶替。项数只有方案敲定不同（c2 七项、这里八项），其余一样，但内容没核过。
 * 逐项对过 c2 导出，下面这些没设，用到时自己补：
 *   - 飞书、名单类：教练范围对照、线索分配的部门与起点、本人接收、只看名单、卡点角色、票据标记等，导出里只有长度，没有内容；
 *   - 其余规则的起算时刻（线索验证超时、待认领、无意义沟通、整句重复、首次有效等）和一次性迁移记号；
 *   - 超时回收在 c2 是关的，关着时存的各节点 60 天和起算日没抄；节点推进的生效时刻导出里没有。
 */
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 规则 } from "@/lib/enterprise/rules";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 教练范围开关key } from "@/lib/enterprise/coach-scope";
import { 公海按线开关key } from "@/lib/enterprise/pool-by-line-switch";
import { 不设配额key } from "@/lib/enterprise/lead-assign";
import { 停表开关key, 停表起key } from "@/lib/enterprise/stop-clock-settings";
import { 录音点评开关键 } from "@/lib/enterprise/recording/rec-db";
import { 市场判定开关key, 市场判定起点key } from "@/lib/enterprise/market-judge-core";
import { 超时转生效key } from "@/lib/enterprise/reply-overdue";
import { 默认组织规则 } from "@/lib/project-core/org-rules";
import { 建议必填 } from "@/lib/project/required";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

export const C2可见范围开关: readonly string[] = [公海按线开关key, 规则.字段权限.key, 规则.线索分配.key];

/** 库里存 true 的开关（可见范围那三个在上面） */
const 其余开关: readonly string[] = [
  规则.按组织看客户.key, 教练范围开关key, 不设配额key, 停表开关key, 市场判定开关key, 录音点评开关键,
  "enterprise.create_roles.on", "enterprise.pending_claim_remind.on",
  "enterprise.rule.lead_giveup", "enterprise.rule.market_review", "enterprise.rule.reply_overdue", "enterprise.rule.share_confirm",
];
const 能力: readonly string[] = [
  "attach-usage", "dedup-trace-card", "finance-mgmt", "guide-agent", "home-paste-confirm-first", "home-paste-direct-write", "invoice-by-amount",
  "mobile-bottom-nav", "multi-contract", "onboarding-guide", "payment-fx", "prebrief", "receive-calendar", "recording-star", "review-card",
  "scene-pack", "script-library", "skill-score",
];

/** 组织规则：节点推进开、三态开（内外贸都是 21 / 42 / 1，成交 365）、每人上限 999、不按节点天数回收 */
export const C2组织规则 = {
  ...默认组织规则,
  公海: { ...默认组织规则.公海, 持有上限开: true, 默认上限: 999 },
  节点推进: { ...默认组织规则.节点推进, 开: true, 必填: 建议必填 as Record<string, string[]> },
  三态: {
    ...默认组织规则.三态, 开: true,
    内贸: { 沉睡: 21, 待回收: 42, 进公海: 1 }, 外贸: { 沉睡: 21, 待回收: 42, 进公海: 1 }, 成交: { 活跃段: 365 },
  },
};

export async function 设C2可见范围(开: boolean): Promise<void> {
  for (const k of C2可见范围开关) await setSetting(k, 开);
  invalidateSettingsCache();
  忘掉企业版范围();
}

/** 全套；早 = 各规则的生效时刻，要早于造数的时间 */
export async function 设C2全部(早: Date): Promise<void> {
  await setSetting("business", { ...DEFAULT_BUSINESS, projectMode: true });
  await setSetting("orgRules", C2组织规则);
  for (const k of 其余开关) await setSetting(k, true);
  for (const k of [停表起key, 市场判定起点key, 超时转生效key]) await setSetting(k, 早.toISOString());
  清能力缓存();
  for (const k of 能力) await 写能力开关(k, true);
  await 设C2可见范围(true);
}
