/**
 * 功能使用计数 · 登记表（1215A-15）：只有登记在这里的功能名才收（服务端和客户端同一份）。
 * 只给「操作日志（AuditLog）和访问日志（nginx）都数不到」的功能加计数，前两类不重复记；清单全文见 tests/ent-use-count.test.ts 的对拍。
 * 加新功能：这里登记一行 + 调用处用同一个名字；tests/ent-use-count.test.ts 守卫「登记表和调用处一一对应」。
 * 本模块不依赖服务端代码，浏览器组件也能 import。
 */
import { 页面表 } from "../use-count-pages";
export type 使用功能 = { 键: string; 名: string; 入口: string; /** 整页：地址模式（:x 是任意一段），打开该页就记（AppShell 外那一个 PageOpenCount，不逐页接） */ 页?: string; /** 受哪个能力开关管（Setting「enterprise.cap.<键>」，没拨开 = 功能没打开，零计数 SQL 标「没打开」而不是「没人用」；没有开关的不写） */ 开关?: string };

const 基础功能: readonly 使用功能[] = [
  { 键: "guide-agent", 名: "引导助手回答", 入口: "首页 AI 问「怎么用」（lib/agent/usage-tool.ts）" },
  { 键: "prebrief-open", 名: "见客户前速览打开", 入口: "项目详情 AI 卡「战前速览」按钮（projects/[id]/AiCardEntry.tsx）" },
  { 键: "review-open", 名: "AI 复盘卡打开", 入口: "项目详情 AI 卡「复盘」按钮（同上）", 开关: "review-card" },
  { 键: "attach-usage-view", 名: "附件占比页签查看", 入口: "设置 › 附件占比（settings/AttachUsageTab.tsx）" },
  { 键: "guide-card-show", 名: "新人引导卡出现", 入口: "全站浮层（components/guide/GuideCard.tsx）", 开关: "onboarding-guide" },
  { 键: "guide-card-skip", 名: "新人引导卡跳过", 入口: "全站浮层「跳过」", 开关: "onboarding-guide" },
  { 键: "guide-video-open", 名: "新人引导视频打开", 入口: "引导卡「看 30 秒视频」", 开关: "onboarding-guide" },
  { 键: "scene-pack-view", 名: "场景包页签查看", 入口: "设置 › 场景包（settings/ScenePackTab.tsx）", 开关: "scene-pack" },
  { 键: "scene-pack-preview", 名: "场景包预览", 入口: "场景包点某个包出预览框", 开关: "scene-pack" },
  { 键: "dupe-trail-open", 名: "查重留痕卡展开", 入口: "客户详情「查重留痕」折叠块（customers/[id]/DupeTrailCard.tsx）" },
  { 键: "proj-stage-tab", 名: "项目详情阶段页签切换", 入口: "项目详情阶段页签（projects/[id]/ProjectStages.tsx）" },
  { 键: "settings-nav", 名: "设置目录跳转", 入口: "设置页左侧目录点击（settings/SettingsView.tsx）" },
  // —— 15b-3：补漏的 10 个弹层 / 抽屉 / 切换 ——
  { 键: "bell-open", 名: "铃铛打开", 入口: "左栏「消息」、顶栏铃铛（components/NoticeBell.tsx）" },
  { 键: "global-search", 名: "全局搜索框打开", 入口: "⌘K / 搜索框（components/CommandBar.tsx）" },
  { 键: "cust-ai-drawer", 名: "客户详情 AI 抽屉打开", 入口: "客户详情 AI 抽屉（customers/[id]/RecordView.tsx）" },
  { 键: "cust-history", 名: "客户历史变更框打开", 入口: "客户详情「历史变更」（customers/[id]/HistoryChanges.tsx）" },
  { 键: "proj-view-toggle", 名: "项目列表 / 看板切换", 入口: "项目页视图切换（projects/ProjectsView.tsx）" },
  { 键: "plans-drawer", 名: "跟进计划抽屉打开", 入口: "跟进计划抽屉（follow-ups/plans/PlansDrawer.tsx）" },
  { 键: "report-drill", 名: "报表下钻抽屉打开", 入口: "报表点一段 / 一个人（reports/ReportsView.tsx）" },
  { 键: "channel-drawer", 名: "渠道抽屉打开", 入口: "渠道详情抽屉（channels/ChannelDrawer.tsx）" },
  { 键: "proj-customer-card", 名: "项目里客户只读卡打开", 入口: "项目详情点客户名（projects/[id]/CustomerReadonlyCard.tsx）" },
  { 键: "whats-new-all", 名: "更新说明「全部」打开", 入口: "左栏更新记录（components/WhatsNew.tsx）" },
] as const;

/** 整页打开类受哪个能力开关管（页面表里没有开关一列） */
const 页面开关: Record<string, string> = {"page-coach-desk": "coach-desk", "page-skill-score": "skill-score", "page-script-library": "script-library"};
export const 使用功能表: readonly 使用功能[] = [
  ...基础功能,
  ...页面表.map(([键, 页, 名]): 使用功能 => ({ 键, 名, 入口: 名.replace(/^打开/, ""), 页, ...(页面开关[键] ? { 开关: 页面开关[键] } : {}) })),
];

const 键集 = new Set(使用功能表.map((f) => f.键));
export const 登记了 = (键: unknown): 键 is string => typeof 键 === "string" && 键集.has(键);
export { 页面功能 } from "../use-count-pages";
