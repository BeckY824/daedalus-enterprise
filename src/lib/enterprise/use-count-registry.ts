/**
 * 功能使用计数 · 登记表（1215A-15）：只有登记在这里的功能名才收（服务端和客户端同一份）。
 * 只给「操作日志（AuditLog）和访问日志（nginx）都数不到」的功能加计数，前两类不重复记；清单全文见 tests/ent-use-count.test.ts 的对拍。
 * 加新功能：这里登记一行 + 调用处用同一个名字；tests/ent-use-count.test.ts 守卫「登记表和调用处一一对应」。
 * 本模块不依赖服务端代码，浏览器组件也能 import。
 */
export type 使用功能 = { 键: string; 名: string; 入口: string; /** 整页：地址模式（:x 是任意一段），打开该页就记（AppShell 外那一个 PageOpenCount，不逐页接） */ 页?: string; /** 受哪个能力开关管（Setting「enterprise.cap.<键>」，没拨开 = 功能没打开，零计数 SQL 标「没打开」而不是「没人用」；没有开关的不写） */ 开关?: string };

export const 使用功能表: readonly 使用功能[] = [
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
  // —— 15b-2：每个主导航页 / 详情页一个「打开」（真的看到才记：layout 里的 PageOpenCount，后台标签 / 预热不记，同人同页 30 分钟一次）——
  { 键: "page-dashboard", 名: "打开首页", 入口: "首页", 页: "/dashboard" },
  { 键: "page-customers", 名: "打开客户列表", 入口: "客户", 页: "/customers" },
  { 键: "page-cust-detail", 名: "打开客户详情", 入口: "客户详情", 页: "/customers/:id" },
  { 键: "page-cust-dupes", 名: "打开重复客户页", 入口: "客户 › 重复", 页: "/customers/dupes" },
  { 键: "page-cust-merge", 名: "打开合并申请页", 入口: "客户 › 合并申请", 页: "/customers/merge-requests" },
  { 键: "page-projects", 名: "打开项目列表", 入口: "项目", 页: "/projects" },
  { 键: "page-proj-detail", 名: "打开项目详情", 入口: "项目详情", 页: "/projects/:id" },
  { 键: "page-proj-attach", 名: "打开挂靠页", 入口: "项目 › 挂靠", 页: "/projects/attach" },
  { 键: "page-proj-cold", 名: "打开冷项目页", 入口: "项目 › 冷项目", 页: "/projects/cold" },
  { 键: "page-proj-handover", 名: "打开交接页", 入口: "项目 › 交接", 页: "/projects/handover" },
  { 键: "page-pool", 名: "打开公海", 入口: "公海", 页: "/pool" },
  { 键: "page-pool-approvals", 名: "打开公海审批", 入口: "公海 › 审批", 页: "/pool/approvals" },
  { 键: "page-leads", 名: "打开新线索", 入口: "新线索", 页: "/leads" },
  { 键: "page-plans", 名: "打开跟进计划", 入口: "计划", 页: "/follow-ups/plans" },
  { 键: "page-overview", 名: "打开看板 / 复盘", 入口: "复盘（数据）", 页: "/overview" },
  { 键: "page-channels", 名: "打开渠道", 入口: "渠道", 页: "/channels" },
  { 键: "page-invoicing", 名: "打开开票", 入口: "开票", 页: "/invoicing" },
  { 键: "page-settings", 名: "打开设置", 入口: "设置", 页: "/settings" },
  { 键: "page-contacts", 名: "打开联系人", 入口: "联系人", 页: "/contacts" },
  { 键: "page-coach-desk", 名: "打开教练台", 入口: "教练台", 页: "/coach-desk", 开关: "coach-desk" },
  { 键: "page-coach-preview", 名: "打开教练预览", 入口: "教练预览", 页: "/coach-preview" },
  { 键: "page-skill-score", 名: "打开能力矩阵", 入口: "能力矩阵", 页: "/skill-score", 开关: "skill-score" },
  { 键: "page-script-library", 名: "打开话术库", 入口: "话术库", 页: "/script-library", 开关: "script-library" },
  { 键: "page-objections", 名: "打开异议库", 入口: "异议库", 页: "/objections" },
  { 键: "page-feishu-inbox", 名: "打开飞书收件", 入口: "飞书收件", 页: "/feishu-inbox" },
  // —— 15b-3：补漏的 10 个弹层 / 抽屉 / 切换 ——
  { 键: "bell-open", 名: "铃铛打开", 入口: "顶栏铃铛（components/NoticeBell.tsx）" },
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

/** 地址 → 页面功能键（没登记的页 = null）。精确按段匹配，:x 当任意一段；纯函数，浏览器 / 服务端都能用 */
export function 页面功能(pathname: string): string | null {
  const 段 = pathname.split("?")[0].split("/").filter(Boolean);
  for (const f of 使用功能表) {
    if (!f.页) continue;
    const 模 = f.页.split("/").filter(Boolean);
    if (模.length === 段.length && 模.every((m, i) => m[0] === ":" || m === 段[i])) return f.键;
  }
  return null;
}

const 键集 = new Set(使用功能表.map((f) => f.键));
export const 登记了 = (键: unknown): 键 is string => typeof 键 === "string" && 键集.has(键);
