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
import LeadAssignCard from "./LeadAssignCard";
import type { 分配情况, 回收上限块, 回收暂停成员 } from "../leads/assign-actions";
import { 我能做什么, type 设置身份 } from "@/lib/enterprise/settings-scope";
import { 落到哪一段 } from "@/lib/enterprise/settings-page";
import { PermTab, RulesTab } from "./IdentityTabs";
import HolidayCard from "./HolidayCard";
import { 角色名, type 业务角色 } from "@/lib/sync/dept-policy";
import type { BusinessConfig } from "@/lib/business-config";
import type { AiUsage } from "@/lib/ai-usage";
import { 滚法 } from "@/lib/reduced-motion";
import MergeLedgerTab from "./MergeLedgerTab";
import SegBoundary from "./SegBoundary";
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
  switches: ["开关", "进程推进", "节点推进", "三态", "客户回收", "进程时限", "超时回收", "录音", "飞书推送", "通讯录同步", "持有上限", "配额", "主动放弃", "豁免", "市场复核", "字段权限", "推进权限", "销售教练", "教练", "点评"],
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

/**
 * 一页连续里的「懒挂载」段（12-07 设置页改版）：22 栏全挂的话进页就同时起十几个取数
 * （导入记录、回收站、开关总览、企业版导入都是挂载时自己去拉），所以离视口 1200px 以外的段只画占位，
 * 滚近了（或被点中 / 搜中 / ?tab= 指到）才挂真内容，挂上后不再卸（卸了会丢没存的编辑）。
 * 没有 IntersectionObserver（测试环境、极老浏览器）直接全挂。
 */
function LazySeg({ 强, 最小高 = 320, children }: { 强: boolean; 最小高?: number; children: React.ReactNode }) {
  const [挂, set挂] = useState(() => typeof IntersectionObserver === "undefined");
  const 框 = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = 框.current;
    if (挂 || 强 || !el) return;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) set挂(true); }, { rootMargin: "1200px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [挂, 强]);
  if (挂 || 强) return <>{children}</>;
  const 样: React.CSSProperties = { minHeight: 最小高 };
  return <div ref={框} className="set-sec-ph" aria-busy="true" style={样}>正在加载…</div>;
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
  机器,
  用邮箱登录 = false,
  项目设置 = null,
  企业版 = false,
  组织架构 = null,
  企业版导入 = false,
  导入记录 = true,
  回收站 = false,
  导出记录 = null,
  合并台账 = null,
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
  /** 「导出记录」那一栏（11-03）：最近 200 次导出，只给系统管理员；null = 不摆 */
  导出记录?: AuditRow[] | null;
  /** 「合并台账」那一栏（12-02，客户 E-336 / E-337 / E-339）：项目合并一单一行，只给系统管理员；两个动作由 SettingsBody 传进来，null = 不摆 */
  合并台账?: { 查: typeof 查合并台账; 导出: typeof 导出合并台账Action } | null;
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
}) {
  const 身份名 = 身份 === "系统管理员" ? "总管理（系统管理员）" : 身份 === "只读管理员" ? (我的角色.includes("coach") && !我的角色.includes("admin") ? "销售教练（只读）" : "管理员（只读）")
    : 我的角色.map((r) => (r === "director" && 条线 ? "条线总管理" : 角色名[r as 业务角色] ?? r)).join("、") || "还没设业务角色";
  const [搜, set搜] = useState("");
  /** 点中 / 搜中 / ?tab= 指到的段要先挂上真内容（懒挂载），挂过的不再卸 */
  const [强挂, set强挂] = useState<ReadonlySet<string>>(new Set());
  /** 开关总览的「在 X 里看」要调下面的 跳到，它在目录之后才定义：经 ref 转一手 */
  const 跳到Ref = useRef<((key: string, o?: { 词?: string | null; 闪?: boolean; 平滑?: boolean }) => void) | null>(null);
  const timeZone = useBusinessTimeZone();
  const pathname = usePathname();
  const 写明的栏 = useSearchParams().get("tab");
  /** 自己写进地址栏的最近一个 tab：useSearchParams 跟着变时不当成「外面又指了一次」 */
  const 我写的栏 = useRef<string | null>(null);
  /** 点了目录后一小会儿内，滚动高亮听点的那个，不听 IntersectionObserver（平滑滚动路过的段不抢亮） */
  const 锁到 = useRef(0);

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
    { key: "members", label: "团队成员", children: <MembersTab users={users} me={me} isAdmin={isAdmin && !只读} 用邮箱登录={用邮箱登录} 企业版={企业版} 部门={组织架构?.部门} 成员部门={组织架构 ? Object.fromEntries(组织架构.成员.map((m) => [m.id, m.deptId ?? null])) : undefined} /> },
    { key: "keymap", label: "快捷键", children: <KeymapTab /> },
    { key: "appearance", label: "外观", children: <AppearanceTab /> },
    { key: "password", label: "登录与密码", children: <PasswordTab 机器={机器} /> },
    // AI 接入、业务配置全团队一份，只有老板（企业版：总管理）改；企业版管理员只读看，控件整栏灰掉（服务端 requireAdmin 另外拦）
    ...(isAdmin ? [{ key: "ai", label: "AI 接入", children: <ConfigProvider componentDisabled={只读}><AiSettingsTab llm={llm} usage={aiUsage} 企业版={企业版} /></ConfigProvider> }] : []),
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
    { key: "audit", label: "操作日志", children: <AuditTab logs={logs} 范围={销管看日志 ? "自己和下属" : undefined} /> },
    ...(销管看日志 && 拦截记录 ? [{ key: "blocks", label: "必填拦截记录", children: <RequiredBlockTab rows={拦截记录} /> }] : []),
    /*
      开关总览（设置开关 N1，11-23）：只给系统管理员（P-全局-02，isAdmin = 能进设置；只个人的人下面那行过滤掉，带 ?tab=switches 落回第一栏）。
      数据它自己读（switch-actions.ts，服务端再判一次）。放在数组最后：搜「节点推进」这类词时项目模式那张卡排在前面，分组看 分组表
      「在 X 里看」= 切到那一栏、滚到那张卡亮一下（同搜索直达）
    */
    ...(企业版 && isAdmin && !只读 ? [{ key: "switches", label: "开关总览", children: (
      <SwitchesTab 去卡={(key, 找) => {
        跳到Ref.current?.(key, { 词: 找, 闪: true });
      }} />
    ) }] : []),
  ]
    .filter((x) => !只个人 || ["profile", "password", "keymap", "appearance", "perm", "quota", "assign", "rules", "trash"].includes(x.key) || (销管看日志 && (x.key === "audit" || x.key === "blocks")))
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
        ["全公司规则", ["rules"]],
      ]
    : [
        ["我自己", ["profile", "password", "keymap", "appearance", "perm"]],
        ["团队与权限", ["switches", "members", "org"]],
        ["线索和公海", ["recycle", "project"]],
        ["业务与 AI", ["business", "ai"]],
        ["数据", ["imports", "enterprise", "exports", "merges", "trash", "audit"]],
      ];

  const 段们 = 目录.map((x) => x.key);
  const [高亮, set高亮] = useState<string | null>(null);
  /** 左目录亮哪项：滚动时跟着变；没动过就是 ?tab= 指的那段，再没有就是第一段 */
  // 回收次数「确认恢复」通知链到 ?tab=quota：市场管理那一边没有线索配额栏、这一栏叫「线索分配」（assign），落到那里
  const 要的栏 = 写明的栏 === "quota" && !段们.includes("quota") && 段们.includes("assign") ? "assign" : 写明的栏;
  const 当前 = 高亮 && 段们.includes(高亮) ? 高亮 : 落到哪一段(要的栏, 段们) ?? 目录[0].key;
  const 定时们 = useRef<number[]>([]);
  useEffect(() => () => 定时们.current.forEach((t) => window.clearTimeout(t)), []);

  /**
   * 滚到某一段。点目录用平滑滚（减弱动态时瞬移）；?tab= 进页、搜索直达用瞬移。
   * 段前面还有没挂的占位（高度和真内容不一样），到了以后再对齐一次：平滑滚完补一次，瞬移的补三次；
   * 命中具体某张卡（词）就在段挂好后找到那张卡、滚到、亮 1.5 秒；命中整栏、回车时段标题亮一下。
   */
  function 跳到(key: string, o: { 词?: string | null; 闪?: boolean; 平滑?: boolean } = {}) {
    if (!段们.includes(key)) return;
    set强挂((m) => (m.has(key) ? m : new Set(m).add(key)));
    set高亮(key);
    锁到.current = Date.now() + 1000;
    我写的栏.current = key;
    window.history.replaceState(null, "", `${pathname}?tab=${key}`);
    定时们.current.forEach((t) => window.clearTimeout(t));
    const 段 = () => document.getElementById(key);
    const 对齐 = (行为: ScrollBehavior) => {
      const el = 段();
      if (!el) return;
      const 边 = parseFloat(getComputedStyle(el).scrollMarginTop) || 0;
      if (行为 === "instant" && Math.abs(el.getBoundingClientRect().top - 边) < 4) return;
      el.scrollIntoView({ block: "start", behavior: 行为 });
    };
    const 隔 = (毫秒: number, f: () => void) => 定时们.current.push(window.setTimeout(f, 毫秒));
    window.requestAnimationFrame(() => {
      对齐(o.平滑 ? 滚法() : "instant");
      if (o.平滑) 隔(900, () => 对齐("instant"));
      else [100, 400, 900].forEach((t) => 隔(t, () => 对齐("instant")));
      const 词 = o.词;
      if (词) {
        let 次 = 0;
        const 找 = () => {
          const el = 段();
          const 卡 = el ? 找卡(el, 词) : null;
          if (卡) { 卡.scrollIntoView({ block: "start", behavior: "instant" }); 闪(卡, "set-hit", 1500); return; }
          if (++次 < 8) 隔(150, 找);
          else if (el && o.闪) 闪(el, "set-flash", 1600);
        };
        隔(150, 找);
      } else if (o.闪) {
        const el = 段();
        if (el) 闪(el, "set-flash", 1600);
      }
    });
  }

  useEffect(() => { 跳到Ref.current = 跳到; });

  /* ?tab= 进页、或页内别处软导航到 /settings?tab=xx 又指了一次：滚到那段。没写 tab = 停在页顶 */
  useEffect(() => {
    if (写明的栏 === 我写的栏.current) return;
    const 落 = 落到哪一段(要的栏, 段们);
    我写的栏.current = 写明的栏;
    // URL 变了要滚到对应段并挂载它：这是在把外部（地址栏）状态同步进页面，必须在 effect 里
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (落) 跳到(落);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [写明的栏]);

  /* 往下滚时左目录高亮跟着变：看「视口上沿往下 35%」这条带里最靠前的段 */
  const 段序 = 段们.join(",");
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const 在带里 = new Set<string>();
    const io = new IntersectionObserver((es) => {
      for (const e of es) {
        const k = (e.target as HTMLElement).dataset.setSec ?? "";
        if (e.isIntersecting) 在带里.add(k); else 在带里.delete(k);
      }
      if (Date.now() < 锁到.current) return;
      const 第一个 = 段序.split(",").find((k) => 在带里.has(k));
      if (第一个) set高亮(第一个);
    }, { rootMargin: "-96px 0px -65% 0px" });
    段序.split(",").forEach((k) => { const el = document.getElementById(k); if (el) io.observe(el); });
    return () => io.disconnect();
  }, [段序]);

  const 词 = 搜.trim().toLowerCase();
  /** 命中的是哪一项（页签名、说明没中、具体那一项中了时写出来） */
  const 命中of = (x: (typeof 目录)[number]) =>
    `${x.label}${x.说明}${x.key}`.toLowerCase().includes(词) ? "" : (搜词表[x.key] ?? []).find((w) => w.toLowerCase().includes(词)) ?? null;
  const 搜到的 = 词 ? 目录.filter((x) => 命中of(x) !== null) : 目录;
  /** 从搜索结果过去：命中具体那一项的话到了滚到那张卡 */
  const 搜着去 = (x: (typeof 目录)[number], 闪: boolean) => 跳到(x.key, { 词: 命中of(x) || null, 闪 });
  const 按组排 = (项们: typeof 目录): [string, typeof 目录][] =>
    分组表
      .map(([名, keys]) => [名, keys.map((k) => 项们.find((x) => x.key === k)).filter(Boolean)] as [string, typeof 目录])
      .concat([["其它", 项们.filter((x) => !分组表.some(([, ks]) => ks.includes(x.key)))]])
      .filter(([, 项]) => 项.length > 0);
  const 分好组: [string, typeof 目录][] = 词 ? [["", 搜到的]] : 按组排(目录);
  /** 正文里段的顺序 = 左目录不搜索时的分组顺序（所有段都在，不受搜索影响） */
  const 段序表 = 按组排(目录).flatMap(([, 项]) => 项);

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
        <nav className="set-nav" role="tablist" aria-orientation="vertical" aria-label="设置分类">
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
              id={`set-tab-${x.key}`}
              role="tab"
              aria-selected={当前 === x.key}
              aria-controls={x.key}
              className={`set-nav-i${当前 === x.key ? " on" : ""}`}
              /*
                点目录只在页内滚动，地址栏用原生 history 而不是 router 的 replace：这一页是 force-dynamic 的服务端组件，
                router.replace 改个 ?tab= 会让 Next 把整页重新向服务端要一遍——200 条操作日志、
                成员、AI 配置，桌面端还要去云端问一次余额。切个页签卡半秒，就是这么来的
                （2026-09-17 用户在真机上感觉到「偶尔卡卡的」）。Next 会把原生 pushState/replaceState
                同步进 useSearchParams，所以下面读 tab 的那行照旧生效，刷新、回退也照旧对得上。
              */
              onClick={() => (词 ? 搜着去(x, false) : 跳到(x.key, { 平滑: true }))}
            >
              <b>{x.label}</b>
              <span>{词 && 命中of(x) ? `${x.label} › ${命中of(x)}` : x.说明}</span>
            </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="set-body">
          {只读 && (
            <div className="set-ro" role="note">你是只读管理员：业务数据能看全部、不能改；后台设置只有系统管理员能进。</div>
          )}
          {段序表.map((x) => (
            <section key={x.key} id={x.key} data-set-sec={x.key} className="set-sec" aria-labelledby={`set-h-${x.key}`}>
              <h2 id={`set-h-${x.key}`} className="set-sec-h">{x.label}</h2>
              {x.说明 && <p className="set-sec-sub">{x.说明}</p>}
              <LazySeg 强={强挂.has(x.key)}><SegBoundary 栏={x.key}>{x.children}</SegBoundary></LazySeg>
            </section>
          ))}
        </div>
      </div>
      </div>
    </>
  );
}
