"use client";

import { useBusinessTimeZone } from "@/lib/business-client";
import { 同名带邮箱 } from "@/lib/utils";

import { useEffect, useRef, useState } from "react";
import { ConfigProvider } from "antd";
import { useSearchParams, usePathname } from "next/navigation";
import { PageHead } from "@/components/ui";
import "./settings.css";
import type { SessionUser } from "@/lib/auth";
import type { 机器 } from "./actions";
import MembersTab, { type Row } from "./MembersTab";
import PasswordTab from "./PasswordTab";
import RequiredBlockTab from "./RequiredBlockTab";
import type { 拦截记录行 } from "@/lib/enterprise/log-read";
import AuditTab, { type AuditRow } from "./AuditTab";
import type { 用量行 } from "@/lib/enterprise/credit-usage-report";
import AiSettingsTab, { type LlmView } from "./AiSettingsTab";
import BusinessSettingsTab from "./BusinessSettingsTab";
import AbilityWeightsCard from "./AbilityWeightsCard";
import ImportsTab from "./ImportsTab";
import EnterpriseImportTab from "./EnterpriseImportTab";
import TrashTab from "./TrashTab";
import ProfileTab from "./ProfileTab";
import KeymapTab from "./KeymapTab";
import AppearanceTab from "./AppearanceTab";
import ProjectSettingsTab, { type 项目设置 } from "./ProjectSettingsTab";
import OrgTab, { type 组织架构 } from "./OrgTab";
import RecycleTab, { type 客户回收设置 } from "./RecycleTab";
import SwitchesTab from "./SwitchesTab";
import ScenePackTab from "./ScenePackTab";
import LeadAssignCard from "./LeadAssignCard";
import type { 分配情况, 回收上限块, 回收暂停成员 } from "../leads/assign-actions";
import { 我能做什么, type 设置身份 } from "@/lib/enterprise/settings-scope";
import { PermTab, RulesTab } from "./IdentityTabs";
import HolidayCard from "./HolidayCard";
import { 角色名, type 业务角色 } from "@/lib/sync/dept-policy";
import type { BusinessConfig } from "@/lib/business-config";
import type { AiUsage } from "@/lib/ai-usage";
import { 滚法 } from "@/lib/reduced-motion";
import MergeLedgerTab from "./MergeLedgerTab";
import AttachUsageTab from "./AttachUsageTab";
import type { 查附件占比 } from "./attach-usage-actions";

import LicenseTab from "./LicenseTab";
import HealthTab from "./HealthTab";
import type { 授权信息视图 } from "@/lib/license-view";
import type { 查合并台账, 导出合并台账Action } from "./merge-ledger-actions";

/** 左目录里每一项底下那句话。放在组件外面，免得每次渲染重建 */
const 说明表: Record<string, string> = {
  profile: "你的名字、职位",
  keymap: "键盘上那几个键",
  appearance: "浅色、深色、跟随系统",
  members: "谁能进、谁是管理员",
  password: "改密码、看哪几台机器登录着",
  ai: "走哪把 Key、还剩几次",
  business: "客户 / 学员 这些叫法",
  imports: "导进来的那几批，可撤销",
  exports: "谁导出了哪张表、多少行",
  merges: "项目合并一单一行，对账、导出",
  enterprise: "飞书 / 钉钉 / Excel 导进来、同步、切换",
  audit: "每一次改动的记录",
  blocks: "缺必填被拦下的记录，只看不导出",
  trash: "删了的 30 天内能恢复",
  project: "项目组员角色、成员的上级",
  org: "部门、角色、直属和虚线上级",
  recycle: "沉睡待定、即将回收、自动进公海的天数和占位词",
  quota: "给下属设每月分几条线索",
  assign: "暂停 / 恢复销售参与自动分配",
  perm: "按你的身份，能做和不能做的",
  rules: "影响全公司的规则，只能看",
  switches: "影响全公司的开关，一处看、一处改",
  scene: "一次拨一组开关，下面看全部开关现在的值",
  license: "版本、启用的功能、席位、授权有效期",
  health: "夜扫跑没跑、通知失败率、近期报错",
};

/**
 * 搜设置（原型 st.find）：除了页签名和那一句说明，也搜每一栏里具体的那几项。搜「分配」能搜到线索配额，搜「公海」能搜到客户回收和持有上限。
 * 结果写明在哪个页签、命中哪一项；回车直达第一个，正文亮一下
 */
const 搜词表: Record<string, string[]> = {
  profile: ["名字", "职位"],
  password: ["密码", "退出", "机器"],
  keymap: ["快捷键", "键位"],
  appearance: ["明暗", "深色", "浅色", "主题"],
  members: ["系统管理员", "停用", "离职", "飞书", "解绑", "成员", "销售教练", "教练"],
  org: ["部门", "直属上级", "虚线上级", "字段权限", "销售教练", "教练", "教练字段", "线索分配", "配额", "市场部门", "只看某人", "业务角色", "后台设置谁能改"],
  business: ["叫法", "客户", "学员"],
  project: ["持有上限", "公海", "超时回收", "进程时限", "节点推进", "必填", "字典", "分配方式", "回收原因", "卡点", "阻碍原因", "提成"],
  recycle: ["公海", "沉睡", "即将回收", "天数", "占位词"],
  ai: ["Key", "模型", "MCP", "令牌", "录音点评", "教练点评"],
  imports: ["导入", "撤销"],
  exports: ["导出"],
  merges: ["合并", "撤回", "开票", "对账"],
  enterprise: ["飞书", "钉钉", "Excel", "同步"],
  audit: ["日志", "谁改了", "教练主题", "点评录音", "教练"],
  blocks: ["必填", "拦截", "被拦"],
  trash: ["恢复", "删除"],
  quota: ["配额", "分配", "参与"],
  assign: ["暂停", "恢复", "参与", "自动分配", "配额"],
  perm: ["权限", "能做什么"],
  rules: ["公海", "回收天数", "持有上限", "进程时限", "字段权限", "市场部门", "组织架构", "开通"],
  // 开关总览（设置开关 N3）：老叫法、别名也搜得到
  scene: ["场景包", "轻量", "协同", "强管控", "开关全览", "一键", "套用"],
  switches: ["开关", "进程推进", "节点推进", "三态", "客户回收", "进程时限", "超时回收", "录音", "飞书推送", "通讯录同步", "持有上限", "配额", "主动放弃", "豁免", "市场复核", "字段权限", "推进权限", "销售教练", "教练", "点评"],
  license: ["授权", "席位", "有效期", "版本", "功能", "试验田"],
  health: ["自检", "夜扫", "定时任务", "推送失败", "报错", "耗时"],
};

/**
 * 搜到某一栏里具体那一项时，要滚到的那张卡（11-19：搜「节点推进」回车，切到项目模式却停在顶上，那张卡在三千多像素下面）。
 * 通用锚点，两种都认、先认写明的：
 *   1. 卡上写了 data-set-find="词 词"（卡片标题里没有这个词时用，比如「必填」落在「节点推进」卡）
 *   2. antd 卡片标题里带这个词的（「节点推进」「超时回收」「提成」……不用另写）
 * 都没有 = null，照旧回到正文顶上。加了新卡、新搜索词，标题里带着这个词就自动能直达
 */
function 找卡(容器: HTMLElement, 词: string): HTMLElement | null {
  const 看得见 = (el: Element) => el.getClientRects().length > 0;
  const 写明的 = [...容器.querySelectorAll<HTMLElement>("[data-set-find]")].find((el) => 看得见(el) && (el.dataset.setFind ?? "").split(/\s+/).includes(词));
  if (写明的) return 写明的;
  const 标题 = [...容器.querySelectorAll<HTMLElement>(".ant-card-head-title")].find((el) => 看得见(el) && (el.textContent ?? "").includes(词));
  return 标题?.closest<HTMLElement>(".ant-card") ?? null;
}

/** el 往上第一个真在滚的祖先（overflow auto / scroll 且内容比它高）；都不滚就是窗口 */
function 滚动区(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY;
    if ((oy === "auto" || oy === "scroll") && p.scrollHeight > p.clientHeight + 1) return p;
  }
  return null;
}

/**
 * 换一栏从正文顶上看起。两栏浮层：正文自己是滚动区，归零就行；
 * 整页 /settings 两栏跟窗口滚：正文顶已经滚出可视区上沿才把它滚回来对齐（scroll-margin-top 留一点空），
 * 本来就看得见（没往下滚过）不动，免得页头被顶上去；
 * 上下排（窄屏 / 手机，目录压在正文上面）：点了目录正文还在下面看不到，一律滚到正文顶
 */
function 正文回顶(正文: HTMLElement) {
  正文.scrollTop = 0;
  const 外 = 滚动区(正文);
  const 可视顶 = 外 ? 外.getBoundingClientRect().top : 0;
  const 顶 = 正文.getBoundingClientRect().top;
  const 目录 = 正文.parentElement?.querySelector(".set-nav");
  const 上下排 = !!目录 && 目录.getBoundingClientRect().bottom <= 顶 + 1;
  if (上下排 || 顶 < 可视顶 - 0.5) 正文.scrollIntoView({ block: "start", behavior: "instant" });
}

/** 亮一下：去掉再加回去，连按两次也能重放；到点摘掉。减弱动态时样式里不放动画（settings.css） */
const 亮着: WeakMap<HTMLElement, number> = new WeakMap();
function 闪(el: HTMLElement, 类: string, 毫秒: number) {
  window.clearTimeout(亮着.get(el));
  el.classList.remove(类);
  void el.offsetWidth;
  el.classList.add(类);
  亮着.set(el, window.setTimeout(() => el.classList.remove(类), 毫秒));
}

export default function SettingsView({
  users,
  me,
  isAdmin,
  只读 = false,
  logs,
  llm,
  business,
  aiUsage,
  用量明细,
  机器,
  用邮箱登录 = false,
  项目设置 = null,
  企业版 = false,
  组织架构 = null,
  企业版导入 = false,
  导入记录 = true,
  回收站 = false,
  场景包 = false,
  导出记录 = null,
  合并台账 = null,
  附件占比 = null,
  只个人 = false,
  销管看日志 = false,
  拦截记录 = null,
  客户回收 = null,
  线索配额 = null,
  仅回收暂停栏 = null,
  线索分配栏 = null,
  身份 = "系统管理员",
  我的角色 = [],
  条线 = false,
  授权信息 = null,
}: {
  users: Row[];
  me: SessionUser;
  isAdmin: boolean;
  /** 企业版管理员（admin）：设置页能看、不能改（11-01）。AI 接入 / 业务配置控件全灰，团队成员不给编辑 */
  只读?: boolean;
  logs: AuditRow[];
  llm: LlmView;
  business: BusinessConfig;
  aiUsage: AiUsage;
  /** 点数计量开着才有（T-0208）：AI 接入页签里「人 × 功能 × 天」 */
  用量明细?: 用量行[];
  /**
   * 用这个云端账号登录着的桌面端机器。**null 表示这一栏不适用**（自部署版、共享工作区），
   * 空数组表示一台都没有。见 actions.ts 的 我的控制面账号。
   */
  机器: 机器[] | null;
  /** 托管版：成员的登录标识是邮箱，不是用户名。见 MembersTab 表单里那段注释 */
  用邮箱登录?: boolean;
  /** 项目模式开着时多一栏「项目模式」；null = 开关关着，这一栏不出现 */
  项目设置?: 项目设置 | null;
  /**
   * 企业版（私有部署的网页版）：快捷键、AI 接入两栏里不提桌面端、我们的云端和隐私政策；
   * 停用成员多了离职交接（放进公海、先清点）
   */
  企业版?: boolean;
  /** 企业版多一栏「组织架构」；null = 不是企业版，这一栏不出现 */
  组织架构?: 组织架构 | null;
  /** 企业版（CRM_ENTERPRISE=1）的管理员：多一栏「企业版导入」（飞书 / 钉钉 / Excel 首次导入、同步、切换） */
  企业版导入?: boolean;
  /** 「导入记录」那一栏：企业版只给能导入的人（老板、总管理员），其余照旧都有 */
  导入记录?: boolean;
  /** 企业版：系统管理员、回收站副手多一栏「回收站」（删了的客户 / 项目 / 联系人 / 沟通记录，30 天内能恢复） */
  回收站?: boolean;
  /** 场景包页（P2-3.3）：新功能开着("scene-pack") 开着 + 系统管理员；c2 现状模式下是 false，入口不出现 */
  场景包?: boolean;
  /** 「导出记录」那一栏（11-03）：最近 200 次导出，只给系统管理员；null = 不摆 */
  导出记录?: AuditRow[] | null;
  /** 「合并台账」那一栏（12-02，客户 E-336 / E-337 / E-339）：项目合并一单一行，只给系统管理员；两个动作由 SettingsBody 传进来，null = 不摆 */
  合并台账?: { 查: typeof 查合并台账; 导出: typeof 导出合并台账Action } | null;
  /** 「附件占比」那一栏（二阶段 5.2）：只读统计，只给系统管理员，开关 attach-usage 显式开才有；null = 不摆 */
  附件占比?: { 查: typeof 查附件占比 } | null;
  /** 企业版不是系统管理员（11-03 D3-1）：只摆个人资料、登录与密码、快捷键、外观（回收站副手另有回收站），成员管理、后台设置都不出 */
  只个人?: boolean;
  /** 销售管理（E-490 / E-497）：只个人的人里多两栏「操作日志」「必填拦截记录」，只看自己 + 下属、不放导出；日志由服务端按范围取好 */
  销管看日志?: boolean;
  拦截记录?: 拦截记录行[] | null;
  /** 企业版项目模式多一栏「客户回收」（客户三态的开关、天数、占位词，C16）；null = 不摆 */
  客户回收?: 客户回收设置 | null;
  /** 登录身份（P-界面-46）：系统管理员 / 只读管理员 / 成员 */
  身份?: 设置身份;
  /** 不是系统管理员、手下有能设配额的人（PR10b ③）：单给一栏「线索配额」；null = 不摆（系统管理员在组织架构里设） */
  线索配额?: { 行: 分配情况; 不限额: boolean } | null;
  /** 「线索分配」规则关着、不是系统管理员的人：被暂停成员的确认恢复（落在「线索配额」栏，通知链接 ?tab=quota 到这）；null = 不摆 */
  仅回收暂停栏?: { 暂停们: 回收暂停成员[]; 回收上限?: 回收上限块 | null } | null;
  /** 市场管理（客户 11-21 选 A）：单给一栏「线索分配」，只能暂停 / 允许销售参与自动分配；null = 不摆（系统管理员在组织架构里改） */
  线索分配栏?: { 行: 分配情况; 不限额: boolean; 回收上限?: 回收上限块 | null } | null;
  /** 我的业务角色（「我能做什么」按它列） */
  我的角色?: string[];
  /** 是条线总管理（总管理设了业务线） */
  条线?: boolean;
  /** 「授权信息」只读卡（2.2）：只给能进设置的系统管理员 / 只读管理员；null = 不摆 */
  授权信息?: 授权信息视图 | null;
}) {
  const 身份名 = 身份 === "系统管理员" ? "总管理（系统管理员）" : 身份 === "只读管理员" ? (我的角色.includes("coach") && !我的角色.includes("admin") ? "销售教练（只读）" : "管理员（只读）")
    : 我的角色.map((r) => (r === "director" && 条线 ? "条线总管理" : 角色名[r as 业务角色] ?? r)).join("、") || "还没设业务角色";
  const [搜, set搜] = useState("");
  /**
   * 搜索直达（回车、点结果）：切到哪一栏、命中的是哪个词（null = 命中整栏）、要不要亮一下。
   * 切栏走 history.replaceState，useSearchParams 跟上可能晚一拍，所以记在这里，等正文真换成那一栏再滚
   */
  const 待跳 = useRef<{ key: string; 词: string | null; 闪: boolean } | null>(null);
  const [跳次, set跳次] = useState(0);
  // 当前页签由地址栏 ?tab= 决定：中栏那列设置项就是一组带 tab 的链接，刷新、回退都对得上
  const timeZone = useBusinessTimeZone();
  const pathname = usePathname();
  const 写明的栏 = useSearchParams().get("tab");
  const tab = 写明的栏 ?? "members";

  /** 设置的几项。说明一句话写清这一项管什么——只有名字的话，「业务配置」是个谜 */
  // 持有上限名单每人一行：同名的带邮箱才分得清是谁（10-27）
  const 在职 = users.filter((u) => u.active);
  const 叫 = 同名带邮箱(在职);
  const 持有成员 = 在职.map((u) => ({ id: u.id, name: 叫.get(u.id)! }));
  const 目录: { key: string; label: string; 说明: string; children: React.ReactNode }[] = [
    /**
     * 个人资料排第一：这一页最常被打开的原因是「改我自己的什么」，
     * 而不是「管别人」。改名以前只在「团队成员」那个只有管理员打得开的弹窗里，
     * 于是销售想改自己的名字得去求管理员。
     */
    { key: "profile", label: "个人资料", children: <ProfileTab me={{ name: me.name, title: me.title, email: me.email }} /> },
    { key: "members", label: "团队成员", children: <MembersTab users={users} me={me} isAdmin={isAdmin && !只读} 用邮箱登录={用邮箱登录} 企业版={企业版} /> },
    { key: "keymap", label: "快捷键", children: <KeymapTab /> },
    { key: "appearance", label: "外观", children: <AppearanceTab /> },
    { key: "password", label: "登录与密码", children: <PasswordTab 机器={机器} /> },
    // AI 接入、业务配置全团队一份，只有老板（企业版：总管理）改；企业版管理员只读看，控件整栏灰掉（服务端 requireAdmin 另外拦）
    ...(isAdmin ? [{ key: "ai", label: "AI 接入", children: <ConfigProvider componentDisabled={只读}><AiSettingsTab llm={llm} usage={aiUsage} 用量明细={用量明细} 企业版={企业版} /></ConfigProvider> }] : []),
    ...(isAdmin ? [{ key: "business", label: "业务配置", children: <ConfigProvider componentDisabled={只读}><BusinessSettingsTab value={business} 多人={users.filter((u) => u.active).length > 1} 企业版={企业版} />{企业版 && <AbilityWeightsCard />}</ConfigProvider> }] : []),
    ...(组织架构 ? [{ key: "org", label: "组织架构", children: <OrgTab value={组织架构} /> }] : []),
    ...(项目设置 ? [{ key: "project", label: "项目模式", children: <ProjectSettingsTab value={项目设置} 成员={持有成员} /> }] : []),
    ...(企业版 ? [{ key: "perm", label: "我能做什么", children: <PermTab 身份名={身份名} 项们={我能做什么(我的角色, 身份, 条线)} /> }] : []),
    ...(企业版 && 只个人 ? [{ key: "rules", label: "全公司规则", children: <><RulesTab /><HolidayCard /></> }] : []),
    ...(线索配额 ? [{ key: "quota", label: "线索配额", children: <LeadAssignCard rows={线索配额.行} 不限额={线索配额.不限额} /> }] : []),
    ...(仅回收暂停栏 ? [{ key: "quota", label: "线索配额", children: <LeadAssignCard rows={[]} 回收上限={仅回收暂停栏.回收上限 ?? null} 仅回收暂停={仅回收暂停栏.暂停们} /> }] : []),
    ...(线索分配栏 ? [{ key: "assign", label: "线索分配", children: <LeadAssignCard rows={线索分配栏.行} 不限额={线索分配栏.不限额} 回收上限={线索分配栏.回收上限} 只拨暂停 /> }] : []),
    ...(客户回收 ? [{ key: "recycle", label: "客户回收", children: <RecycleTab value={客户回收} /> }] : []),
    ...(导入记录 ? [{ key: "imports", label: "导入记录", children: <ImportsTab /> }] : []),
    ...(企业版导入 ? [{ key: "enterprise", label: "企业版导入", children: <EnterpriseImportTab /> }] : []),
    ...(回收站 ? [{ key: "trash", label: "回收站", children: <TrashTab /> }] : []),
    ...(导出记录 ? [{ key: "exports", label: "导出记录", children: <AuditTab logs={导出记录} 导出 /> }] : []),
    ...(合并台账 ? [{ key: "merges", label: "合并台账", children: <MergeLedgerTab 查={合并台账.查} 导出={合并台账.导出} /> }] : []),
    ...(附件占比 ? [{ key: "attach-usage", label: "附件占比", children: <AttachUsageTab 查={附件占比.查} /> }] : []),
    { key: "audit", label: "操作日志", children: <AuditTab logs={logs} 范围={销管看日志 ? "自己和下属" : undefined} /> },
    ...(销管看日志 && 拦截记录 ? [{ key: "blocks", label: "必填拦截记录", children: <RequiredBlockTab rows={拦截记录} /> }] : []),
    /*
      开关总览（设置开关 N1，11-23）：只给系统管理员（P-全局-02，isAdmin = 能进设置；只个人的人下面那行过滤掉，带 ?tab=switches 落回第一栏）。
      数据它自己读（switch-actions.ts，服务端再判一次）。放在数组最后：搜「节点推进」这类词时项目模式那张卡排在前面，分组看 分组表
      「在 X 里看」= 切到那一栏、滚到那张卡亮一下（同搜索直达）
    */
    ...(企业版 && isAdmin && !只读 && 场景包 ? [{ key: "scene", label: "场景包", children: (
      <ScenePackTab 去卡={(key, 找) => {
        待跳.current = { key, 词: 找, 闪: true };
        window.history.replaceState(null, "", `${pathname}?tab=${key}`);
        set跳次((n) => n + 1);
      }} />
    ) }] : []),
    ...(授权信息 ? [{ key: "license", label: "授权信息", children: <LicenseTab value={授权信息} /> }] : []),
    // 系统自检（11.6 F）：只给系统管理员（同开关总览）；数据服务端另判，别的身份调不到
    ...(企业版 && isAdmin && !只读 ? [{ key: "health", label: "系统自检", children: <HealthTab /> }] : []),
    ...(企业版 && isAdmin && !只读 ? [{ key: "switches", label: "开关总览", children: (
      <SwitchesTab 去卡={(key, 找) => {
        待跳.current = { key, 词: 找, 闪: true };
        window.history.replaceState(null, "", `${pathname}?tab=${key}`);
        set跳次((n) => n + 1);
      }} />
    ) }] : []),
  ]
    .filter((x) => !只个人 || ["profile", "password", "keymap", "appearance", "perm", "quota", "assign", "rules", "trash", "license"].includes(x.key) || (销管看日志 && (x.key === "audit" || x.key === "blocks")))
    // 不是托管版没有「已登录的机器」这一块（机器 = null），说明别提它（D1-2）
    .map((x) => ({ ...x, 说明: x.key === "password" && !机器 ? "改自己的登录密码" : 说明表[x.key] ?? "" })) as { key: string; label: string; 说明: string; children: React.ReactNode }[];

  /**
   * 分组：**「我自己的」和「整个团队的」分开**——这两件事的心理位置不一样。
   * 顺序就是这里的顺序，不跟着上面那个数组走（那个数组是按谁先写的排的）。
   * 没列进来的 key 会落到最后一组，加了新栏忘了分组也不会凭空消失。
   */
  /* 按「我要做什么」分组（原型 st.role，P-界面-46）：按登录身份给，不给切换 */
  const 分组表: [string, string[]][] = 只个人
    ? [
        ["我自己", ["profile", "password", "keymap", "appearance", "perm"]],
        ["带团队", ["quota"]],
        ["线索分配", ["assign"]],
        ["数据", ["trash", "audit", "blocks"]],
        ["全公司规则", ["rules", "license"]],
      ]
    : [
        ["我自己", ["profile", "password", "keymap", "appearance", "perm"]],
        ["团队与权限", ["scene", "switches", "members", "org", "license", "health"]],
        ["线索和公海", ["recycle", "project"]],
        ["业务与 AI", ["business", "ai"]],
        ["数据", ["imports", "enterprise", "exports", "merges", "attach-usage", "trash", "audit"]],
      ];

  /**
   * **真正摆出来的是哪一栏**。地址栏没带 ?tab= 时默认是 members，
   * 但网页版的普通成员看不到它——这时正文落到第一栏（个人资料），
   * 而左边目录还在找 members，于是**哪一项都不亮**，看上去像选中了鼠标停着的那项
   * （2026-09-28 用户截图：「桌面端」发灰、正文是个人资料）。
   * 左边亮哪项、正文画哪栏、读屏的 aria 指向，三处都只认这一个值。
   */
  // 回收次数「确认恢复」通知链到 ?tab=quota：市场管理那一边这一栏叫「线索分配」（assign），落到那里
  const 要的栏 = tab === "quota" && !目录.some((x) => x.key === "quota") && 目录.some((x) => x.key === "assign") ? "assign" : tab;
  const 当前 = 目录.some((x) => x.key === 要的栏) ? 要的栏 : 目录[0].key;
  /*
    换一栏从正文顶上看起，不停在上一栏滚到的位置：浮层两栏归零正文自己的滚动，整页 / 窄屏把窗口（整层）滚回正文顶（11-19 点检：
    整页滚到 1796 再换栏，窗口还停在 1796，「业务配置」直接落在底下保存按钮那里）。进页第一下不动窗口。
    搜索直达命中某张卡：把那张卡滚进视野、亮 1.5 秒；命中整栏：回顶，回车的话正文亮一下（原型 st.find）
  */
  const 正文 = useRef<HTMLDivElement>(null);
  const 上一栏 = useRef<string | null>(null);
  useEffect(() => {
    const el = 正文.current;
    if (!el) return;
    const 首次 = 上一栏.current === null;
    const 换栏了 = !首次 && 上一栏.current !== 当前;
    上一栏.current = 当前;
    const 跳 = 待跳.current;
    if (跳 && 跳.key === 当前) {
      待跳.current = null;
      const 卡 = 跳.词 ? 找卡(el, 跳.词) : null;
      if (卡) {
        el.scrollTop = 0;
        卡.scrollIntoView({ block: "start", behavior: 滚法() });
        闪(卡, "set-hit", 1500);
        return;
      }
      正文回顶(el);
      if (跳.闪) 闪(el, "set-flash", 1600);
      return;
    }
    if (换栏了) 正文回顶(el);
    /*
      地址上写明了要哪一栏（客户页「导入」→ ?tab=enterprise 等）、目录压在正文上面（手机 390）：进页第一下就落到那一栏的正文，
      不停在一屏目录上让人往下找（设计语言 L-A · L-新10，P-全局-02 / P-界面-14）。两栏并排（电脑）时正文本来就在眼前，正文回顶不动窗口
    */
    else if (首次 && 写明的栏 === 当前) {
      const 目录 = el.parentElement?.querySelector(".set-nav");
      if (目录 && 目录.getBoundingClientRect().bottom <= el.getBoundingClientRect().top + 1) 正文回顶(el);
    }
  }, [当前, 跳次, 写明的栏]);

  const 词 = 搜.trim().toLowerCase();
  /** 命中的是哪一项（页签名、说明没中、具体那一项中了时写出来） */
  const 命中of = (x: (typeof 目录)[number]) =>
    `${x.label}${x.说明}${x.key}`.toLowerCase().includes(词) ? "" : (搜词表[x.key] ?? []).find((w) => w.toLowerCase().includes(词)) ?? null;
  const 搜到的 = 词 ? 目录.filter((x) => 命中of(x) !== null) : 目录;
  const 去 = (key: string) => window.history.replaceState(null, "", `${pathname}?tab=${key}`);
  /** 从搜索结果过去：命中具体那一项的话到了滚到那张卡 */
  const 搜着去 = (x: (typeof 目录)[number], 闪: boolean) => {
    待跳.current = { key: x.key, 词: 命中of(x) || null, 闪 };
    去(x.key);
    set跳次((n) => n + 1);
  };
  const 分好组: [string, typeof 目录][] = 词
    ? [["", 搜到的]]
    : 分组表
        .map(([名, keys]) => [名, keys.map((k) => 搜到的.find((x) => x.key === k)).filter(Boolean)] as [string, typeof 目录])
        .concat([["其它", 搜到的.filter((x) => !分组表.some(([, ks]) => ks.includes(x.key)))]])
        .filter(([, 项]) => 项.length > 0);

  return (
    <>
      <PageHead title="设置" subtitle={`${企业版 ? `${身份名} · ${只个人 || 只读 ? "灰掉的只能看" : "按「我要做什么」分组"}` : "成员、AI 与业务配置"} · ${timeZone ? "业务日期按北京时间（UTC+8）" : "业务日期按本机时区"}`} />

      {/*
        左目录，不是顶上一排页签。有两项只有管理员看得到，页签横着排时
        管理员和普通成员看到的宽度都不一样；竖着排还能给每项留一句说明。
        角色仍然是 tablist / tab / tabpanel——读屏按这个认，e2e 也按这个找。
        窄屏下目录仍然是单列，只是压到正文上面（见 globals.css 的 .set）。

        **分组和搜索是 2026-09-17 加的**（对着 Claude / Codex 桌面端那两个设置窗口）：
        项数到了八个，一列平铺就开始要一项项扫。分组把「我自己的」和「整个团队的」分开——
        这两件事的心理位置完全不同。搜索框在项数少时是多余的，但它救的是
        「我知道那个开关叫什么、但不知道它在哪一栏」，而那正是设置页最常见的一次来访。
      */}
      {/* set-box 只为让下面按「正文实际多宽」排（settings.css）：1024 宽 + AI 栏常驻时正文只剩约 420px，按窗口宽度判断还是两栏，设置内容被挤成 150px 一条（10-19 排版闸门） */}
      <div className="set-box">
      <div className="set">
        <div className="set-nav" role="tablist" aria-orientation="vertical" aria-label="设置分类">
          <input
            className="set-search"
            type="search"
            value={搜}
            onChange={(e) => set搜(e.target.value)}
            onKeyDown={(e) => {
              // 回车直达第一个结果：命中具体那一项滚到那张卡、卡亮一下；命中整栏回到正文顶、正文亮一下
              if (e.key === "Enter" && 词 && 搜到的[0]) 搜着去(搜到的[0], true);
            }}
            placeholder="搜一项设置，比如「公海」「分配」"
            aria-label="搜索设置"
          />
          {搜到的.length === 0 && <div className="set-nav-empty">没有匹配的设置项</div>}
          {分好组.map(([组名, 项]) => (
            <div key={组名} className="set-nav-g">
              {/* 搜索时不摆组标题：那时人要的是一份短名单，不是结构 */}
              {!搜.trim() && <div className="set-nav-h">{组名}</div>}
              {项.map((x) => (
            <button
              key={x.key}
              type="button"
              role="tab"
              id={`set-tab-${x.key}`}
              aria-selected={当前 === x.key}
              aria-controls={`set-panel-${x.key}`}
              className={`set-nav-i${当前 === x.key ? " on" : ""}`}
              /*
                用原生 history 而不是 router.replace：这一页是 force-dynamic 的服务端组件，
                router.replace 改个 ?tab= 会让 Next 把整页重新向服务端要一遍——200 条操作日志、
                成员、AI 配置，桌面端还要去云端问一次余额。切个页签卡半秒，就是这么来的
                （2026-09-17 用户在真机上感觉到「偶尔卡卡的」）。Next 会把原生 pushState/replaceState
                同步进 useSearchParams，所以下面读 tab 的那行照旧生效，刷新、回退也照旧对得上。
              */
              onClick={() => (词 ? 搜着去(x, false) : 去(x.key))}
            >
              <b>{x.label}</b>
              <span>{词 && 命中of(x) ? `${x.label} › ${命中of(x)}` : x.说明}</span>
            </button>
              ))}
            </div>
          ))}
        </div>
        <div ref={正文} className="set-body" role="tabpanel" id={`set-panel-${当前}`} aria-labelledby={`set-tab-${当前}`}>
          {只读 && (
            <div className="set-ro" role="note">你是只读管理员：业务数据能看全部、不能改；后台设置只有系统管理员能进。</div>
          )}
          {目录.find((x) => x.key === 当前)?.children}
        </div>
      </div>
      </div>
    </>
  );
}
