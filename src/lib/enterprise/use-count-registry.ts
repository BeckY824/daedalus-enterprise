/**
 * 功能使用计数 · 登记表（1215A-15）：只有登记在这里的功能名才收（服务端和客户端同一份）。
 * 只给「操作日志（AuditLog）和访问日志（nginx）都数不到」的功能加计数，前两类不重复记；清单全文见 tests/ent-use-count.test.ts 的对拍。
 * 加新功能：这里登记一行 + 调用处用同一个名字；tests/ent-use-count.test.ts 守卫「登记表和调用处一一对应」。
 * 本模块不依赖服务端代码，浏览器组件也能 import。
 */
export type 使用功能 = { 键: string; 名: string; 入口: string };

export const 使用功能表: readonly 使用功能[] = [
  { 键: "guide-agent", 名: "引导助手回答", 入口: "首页 AI 问「怎么用」（lib/agent/usage-tool.ts）" },
  { 键: "prebrief-open", 名: "见客户前速览打开", 入口: "项目详情 AI 卡「战前速览」按钮（projects/[id]/AiCardEntry.tsx）" },
  { 键: "review-open", 名: "AI 复盘卡打开", 入口: "项目详情 AI 卡「复盘」按钮（同上）" },
  { 键: "attach-usage-view", 名: "附件占比页签查看", 入口: "设置 › 附件占比（settings/AttachUsageTab.tsx）" },
  { 键: "guide-card-show", 名: "新人引导卡出现", 入口: "全站浮层（components/guide/GuideCard.tsx）" },
  { 键: "guide-card-skip", 名: "新人引导卡跳过", 入口: "全站浮层「跳过」" },
  { 键: "guide-video-open", 名: "新人引导视频打开", 入口: "引导卡「看 30 秒视频」" },
  { 键: "scene-pack-view", 名: "场景包页签查看", 入口: "设置 › 场景包（settings/ScenePackTab.tsx）" },
  { 键: "scene-pack-preview", 名: "场景包预览", 入口: "场景包点某个包出预览框" },
  { 键: "dupe-trail-open", 名: "查重留痕卡展开", 入口: "客户详情「查重留痕」折叠块（customers/[id]/DupeTrailCard.tsx）" },
  { 键: "proj-stage-tab", 名: "项目详情阶段页签切换", 入口: "项目详情阶段页签（projects/[id]/ProjectStages.tsx）" },
  { 键: "settings-nav", 名: "设置目录跳转", 入口: "设置页左侧目录点击（settings/SettingsView.tsx）" },
] as const;

const 键集 = new Set(使用功能表.map((f) => f.键));
export const 登记了 = (键: unknown): 键 is string => typeof 键 === "string" && 键集.has(键);
