"use client";

import { ViewOnlyArea } from "@/components/ViewAsContext";
import { 记一次使用 } from "@/lib/use-count-client";
import { useBusinessTimeZone } from "@/lib/business-client";
import { 同名带邮箱 } from "@/lib/utils"; import { 右边还有, 当前项滑进来 } from "@/lib/edge-more";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { Button, ConfigProvider } from "antd";
import { LockOutlined } from "@/components/icons";
import { useSearchParams, usePathname } from "next/navigation";
import { PageHead } from "@/components/ui";
import { useNavGo } from "@/lib/nav-pending"; import { 记一项, 拦左栏, 补左栏去 } from "@/lib/list-return";
import "./settings.css";
import { 组图标 } from "./group-icons";
import { 去设置事件 } from "./seg/SwitchDesc";
import type { SessionUser } from "@/lib/auth";
import type { 机器 } from "./actions";
import MembersTab, { type Row } from "./MembersTab";
import PasswordTab from "./PasswordTab";
import RequiredBlockTab from "./RequiredBlockTab";
import type { 拦截记录行 } from "@/lib/enterprise/log-read";
import AuditTab, { type AuditRow } from "./AuditTab";
import type { 用量行 } from "@/lib/enterprise/credit-usage-report"; import type { 我的用量 } from "@/lib/enterprise/my-ai-usage";
import AiSettingsTab, { type LlmView } from "./AiSettingsTab";
import BusinessSettingsTab from "./BusinessSettingsTab";
import RecordingStarCard from "./RecordingStarCard";
import CoachDeskCard from "./CoachDeskCard";
import SkillScoreCard from "./SkillScoreCard";
import ImportsTab from "./ImportsTab";
import EnterpriseImportTab from "./EnterpriseImportTab";
import TrashTab from "./TrashTab";
import ProfileTab from "./ProfileTab";
import KeymapTab from "./KeymapTab";
import AppearanceTab from "./AppearanceTab";
import ProjectSettingsTab, { type 项目设置 } from "./ProjectSettingsTab";
import FinanceRatesTab, { type 财务提成比例 } from "./FinanceRatesTab";
import EntDictSection, { AssignUseSection, type 企业选项块 } from "./EntDictSection";
import OrgTab, { type 组织架构 } from "./OrgTab";
import RecycleTab, { type 客户回收设置 } from "./RecycleTab";
import ScenePackTab from "./ScenePackTab";
import LeadAssignCard from "./LeadAssignCard";
import type { 分配情况, 回收上限块, 回收暂停成员 } from "../leads/assign-actions";
import { 我能做什么, type 设置身份 } from "@/lib/enterprise/settings-scope-data";
import { 落点, 组们, 段新位置, 实段 } from "@/lib/enterprise/settings-groups";
import { 跳到项事件 } from "@/lib/settings-jump"; import { 不守了, 人动事件, 守保存位置 } from "@/lib/settings-save-scroll";
import { 没存数, 清没存, 订阅没存, 脏键们 } from "@/lib/settings-dirty";
import { PermTab, RulesTab } from "./IdentityTabs";
import { 段头位, SwitchLastProvider, SettingsBack, useSegList } from "./SegExtras";
import HolidayCard from "./HolidayCard";
import ImportantDaysCard from "./ImportantDaysCard";
import { 角色名, type 业务角色 } from "@/lib/sync/dept-policy";
import type { BusinessConfig } from "@/lib/business-config";
import type { AiUsage } from "@/lib/ai-usage";
import { 滚法 } from "@/lib/reduced-motion";
import MergeLedgerTab from "./MergeLedgerTab";
import { 搜设置, 只个人可见段, 设置项们, 注册表按id, 栏别名, type 搜到项 } from "@/lib/enterprise/settings-registry";
import SegBoundary from "./SegBoundary";
import AttachUsageTab from "./AttachUsageTab"; import FeatureUsageTab from "./FeatureUsageTab";
import type { 查附件占比 } from "./attach-usage-actions"; import type { 查功能使用 } from "./feature-usage-actions";
import LicenseTab from "./LicenseTab"; import HealthTab from "./HealthTab";
import type { 授权信息视图 } from "@/lib/license-view";
import { 说明表 } from "./seg-words";
import SaveBar, { 浮条在, 闪 } from "./SaveBar";
import type { 查合并台账, 导出合并台账Action } from "./merge-ledger-actions";


const 此刻 = () => Date.now();

/** 搜设置：从设置项注册表（lib/enterprise/settings-registry.ts）生成，项级结果，按在场的段过滤 */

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
 * （导入记录、回收站、企业版导入都是挂载时自己去拉），所以离视口 1200px 以外的段只画占位，
 * 滚近了（或被点中 / 搜中 / ?tab= 指到）才挂真内容，挂上后不再卸（卸了会丢没存的编辑）。
 * 没有 IntersectionObserver（测试环境、极老浏览器）直接全挂。
 */
const 无订阅 = () => () => {};
function LazySeg({ 强, 最小高 = 320, children }: { 强: boolean; 最小高?: number; children: React.ReactNode }) {
  // 初值不能直接看 typeof IntersectionObserver：服务端没有它（得 true）、浏览器有（得 false），首帧两边画的不一样 = Hydration failed。
  // useSyncExternalStore：服务端和水合那一帧都用 false，水合完才读真值——没有 IO（测试环境、极老浏览器）就全挂
  const 无观察器 = useSyncExternalStore(无订阅, () => typeof IntersectionObserver === "undefined", () => false);
  const [挂, set挂] = useState(false);
  const 框 = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = 框.current;
    if (挂 || 强 || 无观察器 || !el) return;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) set挂(true); }, { rootMargin: "1200px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [挂, 强, 无观察器]);
  if (挂 || 强 || 无观察器) return <>{children}</>;
  const 样: React.CSSProperties = { minHeight: 最小高 };
  return <div ref={框} className="set-sec-ph" aria-busy="true" style={样}>正在加载…</div>;
}

/** 整页滚（手机）和正文自己滚（电脑）两种都算 */
const 滚到哪 = () => window.scrollY + (document.querySelector(".set-body")?.scrollTop ?? 0);


export default function SettingsView({
  users,
  me,
  isAdmin,
  只读 = false,
  logs,
  llm,
  business,
  aiUsage, 我的AI用量 = null,
  用量明细,
  机器,
  用邮箱登录 = false,
  接收设置 = null,
  接收档 = null,
  不渲染项,
  项目设置 = null,
  财务提成比例 = null,
  企业选项块 = null,
  企业版 = false,
  财务管理开 = false,
  组织架构 = null,
  企业版导入 = false,
  导入记录 = true,
  回收站 = false,
  场景包 = false,
  生效能力,
  导出记录 = null,
  合并台账 = null,
  附件占比 = null, 功能使用 = null,
  只个人 = false,
  销管看日志 = false, 日志更早 = null,
  拦截记录 = null,
  客户回收 = null,
  线索配额 = null,
  仅回收暂停栏 = null, 没限额 = false,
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
  /** 接收设置·本人开关（E-1141）：null = 这个人没有这一栏（团队版、不接收线索的身份） */
  接收设置?: { 接收: boolean; 周末假日接收: boolean; 管理员暂停: boolean } | null;
  /** 按人停表总开关开着才有（T-0423）：付费 = 接收日历等付费项开着；今天 = 北京日 */
  接收档?: { 付费: boolean; 今天: string } | null; /** 本版不渲染的设置项 id：搜索不给（T-1120） */ 不渲染项?: string[]; 我的AI用量?: 我的用量 | "读不出" | null; // 我的AI用量：每个人只有自己的（T-0765），null = 不是企业版
  /** 企业选项字典（分配方式、回收原因、客户类型、客户属性……），在「业务配置」栏的「字段选项」一块；null = 不是企业版 / 看不到设置，不摆 */
  企业选项块?: 企业选项块 | null;
  /** 项目模式开着时多一栏「项目模式」；null = 开关关着，这一栏不出现 */
  项目设置?: 项目设置 | null;
  /** 财务（进不了「项目模式」）的提成比例栏：只有按人那一张卡（T-0697）；没给 = 不摆 */
  财务提成比例?: 财务提成比例 | null;
  /**
   * 企业版（私有部署的网页版）：快捷键、AI 接入两栏里不提桌面端、我们的云端和隐私政策；
   * 停用成员多了离职交接（放进公海、先清点）
   */
  企业版?: boolean;
  /** 「财务管理」开着没有（设置搜索里「可标已开票」的说明按它取） */
  财务管理开?: boolean;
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
  /** 现在真生效的能力开关键（服务端 生效能力of 算）：搜索据此滤掉「卡没渲染」的项（录音加精确认人、能力打分权重等）；不传 = 不按开关滤 */
  生效能力?: string[];
  /** 「导出记录」那一栏（11-03）：最近 200 次导出，只给系统管理员；null = 不摆 */
  导出记录?: AuditRow[] | null;
  /** 「合并台账」那一栏（12-02，客户 E-336 / E-337 / E-339）：项目合并一单一行，只给系统管理员；两个动作由 SettingsBody 传进来，null = 不摆 */
  合并台账?: { 查: typeof 查合并台账; 导出: typeof 导出合并台账Action } | null;
  /** 「附件占比」那一栏（二阶段 5.2）：只读统计，只给系统管理员，开关 attach-usage 显式开才有；null = 不摆 */
  附件占比?: { 查: typeof 查附件占比 } | null; /** 「功能使用情况」（T-0741）：只读，只给系统管理员；null = 不摆 */ 功能使用?: { 查: typeof 查功能使用 } | null;
  /** 企业版不是系统管理员（11-03 D3-1）：只摆个人资料、登录与密码、快捷键、外观（回收站副手另有回收站），成员管理、后台设置都不出 */
  只个人?: boolean;
  /** 销售管理（E-490 / E-497）：只个人的人里多两栏「操作日志」「必填拦截记录」，只看自己 + 下属、不放导出；日志由服务端按范围取好 */
  销管看日志?: boolean; 日志更早?: { at: string; id: string } | null; // 日志更早：费用字段改动还有更早的，最老一条已显示的 at / id（AuditFeeMore 往前取）
  拦截记录?: 拦截记录行[] | null;
  /** 企业版项目模式多一栏「客户回收」（客户三态的开关、天数、占位词，C16）；null = 不摆 */
  客户回收?: 客户回收设置 | null;
  /** 登录身份（P-界面-46）：系统管理员 / 只读管理员 / 成员 */
  身份?: 设置身份;
  /** 不是系统管理员、手下有能设配额的人（PR10b ③）：单给一栏「线索配额」；null = 不摆（系统管理员在组织架构里设） */
  线索配额?: { 表外暂停们?: 回收暂停成员[]; 行: 分配情况; 不限额: boolean } | null;
  /** 「线索分配」规则关着、不是系统管理员的人：被暂停成员的确认恢复（落在「线索配额」栏，通知链接 ?tab=quota 到这）；null = 不摆 */
  仅回收暂停栏?: { 暂停们: 回收暂停成员[]; 回收上限?: 回收上限块 | null } | null; /** 没开通每人每月限额（付费，T-0813）：不出现「配额」字样 */ 没限额?: boolean;
  /** 市场管理（客户 11-21 选 A）：单给一栏「线索分配」，只能暂停 / 允许销售参与自动分配；null = 不摆（系统管理员在组织架构里改） */
  线索分配栏?: { 表外暂停们?: 回收暂停成员[]; 行: 分配情况; 不限额: boolean; 回收上限?: 回收上限块 | null } | null;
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
  /** 搜索框旁的「只看开关」筛选：只留 类型 = 开关 的项；没写词时列出全部开关 */
  const [只开关, set只开关] = useState(false);
  /** 点中 / 搜中 / ?tab= 指到的段要先挂上真内容（懒挂载），挂过的不再卸 */
  const [强挂, set强挂] = useState<ReadonlySet<string>>(new Set());
  /** hashchange 监听只挂一次，要调下面的 去（离开提示那一道），它在目录之后才定义：经 ref 转一手 */
  const 去Ref = useRef<((key: string, o?: { 词?: string | null; 锚?: string; 项id?: string; 闪?: boolean; 平滑?: boolean }) => boolean) | null>(null);
  const timeZone = useBusinessTimeZone();
  const pathname = usePathname();
  const 写明的栏 = useSearchParams().get("tab");
  /** 自己写进地址栏的最近一个 tab：useSearchParams 跟着变时不当成「外面又指了一次」 */
  const 我写的栏 = useRef<string | null>(null);
  /** 点了目录后一小会儿内，滚动高亮听点的那个，不听 IntersectionObserver（平滑滚动路过的段不抢亮） */
  const 锁到 = useRef(0), 补算 = useRef(() => {});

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
    { key: "profile", label: "个人资料", children: <ProfileTab me={{ name: me.name, title: me.title, email: me.email }} 接收设置={接收设置} 接收档={接收档} AI用量={我的AI用量} /> },
    { key: "members", label: "成员与部门", children: <><MembersTab users={users} me={me} isAdmin={isAdmin && !只读} 用邮箱登录={用邮箱登录} 企业版={企业版} 部门={组织架构?.部门} 组织={组织架构 ?? undefined} 成员部门={组织架构 ? Object.fromEntries(组织架构.成员.map((m) => [m.id, m.deptId ?? null])) : undefined} />{组织架构 && <OrgTab value={组织架构} 段="members" />}</> },
    { key: "password", label: "登录与密码", children: <PasswordTab 机器={机器} /> },
    // 快捷键并进外观（2-21）
    { key: "appearance", label: "外观与快捷键", children: <><AppearanceTab /><KeymapTab /></> },
    ...(组织架构 ? [
      { key: "switches", label: "功能开关", children: <OrgTab value={组织架构} 段="switches" 明细={{ 项目: 项目设置, 成员: 持有成员, 回收: 客户回收, 录音: isAdmin && 企业版 }} /> },
      { key: "visibility", label: "谁能看什么", children: <OrgTab value={组织架构} 段="visibility" /> },
      { key: "editwho", label: "谁能改设置", children: <OrgTab value={组织架构} 段="editwho" /> },
      { key: "duties", label: "特殊职责", children: <OrgTab value={组织架构} 段="duties" /> },
    ] : []),
    ...(组织架构 && (组织架构.能改 || 组织架构.功能开关) ? [{ key: "feishu", label: "飞书通讯录与推送", children: <OrgTab value={组织架构} 段="feishu" /> }] : []),
    // AI 接入、业务配置全团队一份，只有老板（企业版：总管理）改；企业版管理员只读看，控件整栏灰掉（服务端 requireAdmin 另外拦）
    ...(isAdmin ? [{ key: "ai", label: "AI 与录音点评", children: <><ConfigProvider componentDisabled={只读}><AiSettingsTab llm={llm} usage={aiUsage} 用量明细={用量明细} 企业版={企业版} />{企业版 && <RecordingStarCard />}{企业版 && <CoachDeskCard />}{企业版 && <SkillScoreCard />}</ConfigProvider>{组织架构 && <OrgTab value={组织架构} 段="ai" />}</> }] : []),
    ...(isAdmin ? [{ key: "business", label: "业务基础", children: <ConfigProvider componentDisabled={只读}><BusinessSettingsTab value={business} 多人={users.filter((u) => u.active).length > 1} 企业版={企业版} />{企业版 && <ImportantDaysCard />}</ConfigProvider> }] : []),
    ...(项目设置 || 企业选项块 ? [{ key: "dicts", label: "下拉选项", children: <>{项目设置 && <ProjectSettingsTab value={项目设置} 成员={持有成员} 段="dicts" />}{企业选项块 && <EntDictSection value={企业选项块} 分配在别处={!!组织架构} />}</> }] : []),
    ...(组织架构 ? [{ key: "lead", label: "线索分配", children: <OrgTab value={组织架构} 段="lead" 插槽={{ 分配方式: 企业选项块 && <AssignUseSection value={企业选项块} />, 节假日: 企业版 && <ConfigProvider componentDisabled={只读}><HolidayCard /></ConfigProvider> }} /> }] : []),
    ...(项目设置 ? [
      { key: "project", label: "阶段与推进", children: <>{组织架构 && <OrgTab value={组织架构} 段="project" />}<ProjectSettingsTab value={项目设置} 成员={持有成员} 段="project" /></> },
      { key: "blockers", label: "卡点与阻碍", children: <ProjectSettingsTab value={项目设置} 成员={持有成员} 段="blockers" /> },
    ] : []),
    ...(客户回收 ? [{ key: "comm", label: "沟通质量", children: <RecycleTab value={客户回收} 部分="词" /> }] : []),
    ...(项目设置 || 客户回收 ? [{ key: "recycle", label: "公海与回收", children: <>{客户回收 && <RecycleTab value={客户回收} 部分="回收" />}{项目设置 && <ProjectSettingsTab value={项目设置} 成员={持有成员} 段="recycle" />}{组织架构 && <OrgTab value={组织架构} 段="recycle" />}</> }] : []),
    ...(项目设置?.提成比例 || 组织架构 ? [{ key: "commission", label: "提成与财务", children: <>{项目设置 && <ProjectSettingsTab value={项目设置} 成员={持有成员} 段="commission" />}{组织架构 && <OrgTab value={组织架构} 段="commission" />}</> }] : []),
    ...(财务提成比例 ? [{ key: "rates", label: "提成", children: <FinanceRatesTab value={财务提成比例} /> }] : []),
    // 「全公司规则」并进「我能做什么」下半（2-20）；只个人身份才摆，和原来一样
    ...(企业版 ? [{ key: "perm", label: "我能做什么", children: <><PermTab 身份名={身份名} 项们={我能做什么(我的角色, 身份, 条线, 没限额)} />{只个人 && <><RulesTab /><HolidayCard 去业务配置改 /></>}</> }] : []),
    ...(线索配额 ? [{ key: "quota", label: "线索分配", children: <LeadAssignCard rows={线索配额.行} 表外暂停们={线索配额.表外暂停们} 不限额={线索配额.不限额} /> }] : []),
    ...(仅回收暂停栏 ? [{ key: "quota", label: "线索分配", children: <LeadAssignCard rows={[]} 回收上限={仅回收暂停栏.回收上限 ?? null} 仅回收暂停={仅回收暂停栏.暂停们} 规则没限额={没限额} /> }] : []),
    ...(线索分配栏 ? [{ key: "assign", label: "线索分配", children: <LeadAssignCard rows={线索分配栏.行} 表外暂停们={线索分配栏.表外暂停们} 不限额={线索分配栏.不限额} 回收上限={线索分配栏.回收上限} 只拨暂停 /> }] : []),
    // 两个导入段合一（2-19）
    ...(导入记录 || 企业版导入 ? [{ key: "imports", label: "导入", children: <>{企业版导入 && <><h3 className="set-sub-h">导入新数据、同步与切换</h3><EnterpriseImportTab /></>}{导入记录 && <><h3 className="set-sub-h">{企业版导入 ? "在首页或 AI 对话框里导入的记录" : "历次导入记录"}</h3><ImportsTab 上面还有={企业版导入} /></>}</> }] : []),
    ...(回收站 ? [{ key: "trash", label: "回收站", children: <TrashTab /> }] : []),
    ...(导出记录 ? [{ key: "exports", label: "导出记录", children: <AuditTab logs={导出记录} 导出 /> }] : []),
    ...(合并台账 ? [{ key: "merges", label: "合并台账", children: <MergeLedgerTab 查={合并台账.查} 导出={合并台账.导出} /> }] : []),
    ...(附件占比 ? [{ key: "attach-usage", label: "附件占比", children: <AttachUsageTab 查={附件占比.查} /> }] : []), ...(功能使用 ? [{ key: "feature-usage", label: "功能使用情况", children: <FeatureUsageTab 查={功能使用.查} /> }] : []),
    { key: "audit", label: "操作日志", children: <AuditTab logs={logs} 更早={日志更早} 范围={销管看日志 ? "自己和下属" : undefined} 查客户={企业版} /> },
    ...(销管看日志 && 拦截记录 ? [{ key: "blocks", label: "必填拦截记录", children: <RequiredBlockTab rows={拦截记录} /> }] : []),
    // 场景包（h2）：只给系统管理员；原「开关总览」一栏已并入搜索框「只看开关」，「去看」直接跳到那张卡
    ...(企业版 && isAdmin && !只读 && 场景包 ? [{ key: "scene", label: "场景包", children: (
      <ScenePackTab 去卡={(key, 找) => { 去Ref.current?.(key, { 词: 找, 闪: true }); }} />
    ) }] : []),
    ...(授权信息 ? [{ key: "license", label: "授权信息", children: <LicenseTab value={授权信息} /> }] : []),
    // 系统自检（11.6 F）：只给系统管理员；数据服务端另判，别的身份调不到
    ...(企业版 && isAdmin && !只读 ? [{ key: "health", label: "系统自检", children: <HealthTab /> }] : []),
  ]
    .filter((x) => !只个人 || 只个人可见段.includes(x.key) || (销管看日志 && (x.key === "audit" || x.key === "blocks")))
    // 不是托管版没有「已登录的机器」这一块（机器 = null），说明别提它（D1-2）
    .map((x) => ({ ...x, 说明: x.key === "password" && !机器 ? "改自己的登录密码" : x.key === "quota" && 没限额 ? "给下属排线索分配" : x.key === "duties" && !组织架构?.财务指定人 ? "回收站副手、可标已开票" : 说明表[x.key] ?? "" })) as { key: string; label: string; 说明: string; children: React.ReactNode }[];

  /**
   * 6 组、一组一页（12-07 单 2a）：左栏列组，当前组底下展开它的段，正文只摆当前组的段。
   * 组表和「段 → 组」在 lib/enterprise/settings-groups.ts；没有任何可见段的组不列。没列进组的段落到「我的」，不会凭空消失。
   */
  const 段组 = (k: string) => 段新位置[k]?.组 ?? "me";
  const 有的组 = 组们.filter((g) => 目录.some((x) => 段组(x.key) === g.key));
  /** 组内段序按组表（段新位置）排，不跟 目录 的写法顺序走：我的 = 个人资料、登录与密码、快捷键、外观、我能做什么 */
  const 段序号 = (k: string) => { const i = Object.keys(段新位置).indexOf(k); return i < 0 ? 999 : i; };
  const 组内段 = (g: string) => 目录.filter((x) => 段组(x.key) === g).sort((a, b) => 段序号(a.key) - 段序号(b.key));

  const 段们 = 目录.map((x) => x.key);
  const 默认组 = 有的组.some((g) => g.key === "people") ? "people" : 有的组[0]?.key ?? "me"; // 有后台权限的落「成员与部门」，其他人落「我的」
  /** 搜索和深链认的段：并进别段的旧 key 也算在场（谁搜得到不变），跳的时候按 实段 换 */
  const 可搜段 = [...段们, "keymap", ...(企业版 && 只个人 ? ["rules"] : []), ...(企业版导入 ? ["enterprise"] : [])];
  const [高亮, set高亮] = useState<string | null>(null);
  /** 当前打开哪一组：没点过就是 ?tab= 指的那组，再没有就是第一个可见组（B3：人人落「我的 › 个人资料」） */
  const [选组, set选组] = useState<string | null>(null);
  const 组默认 = 落点(写明的栏, 段们)?.组 ?? 默认组;
  const 当前组 = 选组 && 有的组.some((g) => g.key === 选组) ? 选组 : 组默认;
  const 本组段 = 组内段(当前组);
  const 词 = 搜.trim().toLowerCase();
  const 搜着 = !!词 || 只开关;
  const 项命中 = 搜着 ? 搜设置(词, new Set(可搜段), { 企业版, 只读, 只开关, 财务管理开, 生效能力: 生效能力 ? new Set(生效能力) : undefined, 不渲染: 不渲染项 && new Set(不渲染项) }).sort((a, b) => 段们.indexOf(实段(a.段, 段们) ?? "") - 段们.indexOf(实段(b.段, 段们) ?? "")) : [];
  /** 整栏命中（页签名、说明）：没有具体项时也给一条 */
  const 栏命中 = 词 && !只开关 ? 目录.filter((x) => `${x.label}${x.说明}${x.key}${栏别名[x.key] ?? ""}`.toLowerCase().includes(词)) : [];
  const 搜到的 = 搜着 ? 目录.filter((x) => 栏命中.includes(x) || 项命中.some((h) => 实段(h.段, 段们) === x.key)) : 目录;
  /** 右侧正文摆哪些段：平时是当前组（一组一页）；「只看开关」下和左栏短名单一样（没开关的段不出） */
  const 摆段 = 只开关 ? 搜到的 : 本组段;
  /** 左目录亮哪项：滚动时跟着变；没动过就是 ?tab= 指的那段，再没有就是本组第一段 */
  const 当前 = 高亮 && 摆段.some((x) => x.key === 高亮) ? 高亮 : (落点(写明的栏, 段们)?.段 && 摆段.some((x) => x.key === 落点(写明的栏, 段们)?.段) ? 落点(写明的栏, 段们)!.段! : 摆段[0]?.key);
  useEffect(() => 当前项滑进来(document.querySelector<HTMLElement>(".set-nav")), [当前, 当前组]);
  const 定时们 = useRef<number[]>([]), 人动次 = useRef(0); // 人动次：跳到 之后人点过、滚过、按过键，就不再自动对齐
  const 正文 = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // 锁着时人动了：100 毫秒后放开；这期间丢掉的观察回调，真滚过就补算一次（滚一下就停也对得上）
    const 人动了 = () => { 人动次.current++; const 放 = Date.now() + 100, y = 滚到哪(); if (锁到.current > 放) { 锁到.current = 放; 定时们.current.push(window.setTimeout(() => { if (滚到哪() !== y) 补算.current(); }, 130)); } }, 放守 = 守保存位置();
    人动事件.forEach((t) => window.addEventListener(t, 人动了, { capture: true, passive: true }));
    return () => { 放守(); 人动事件.forEach((t) => window.removeEventListener(t, 人动了, true)); 定时们.current.forEach((t) => window.clearTimeout(t)); };
  }, []);

  /**
   * 滚到某一段。点目录用平滑滚（减弱动态时瞬移）；?tab= 进页、搜索直达用瞬移。
   * 段前面还有没挂的占位（高度和真内容不一样），到了以后再对齐一次：平滑滚完补一次，瞬移的补三次；
   * 命中具体某张卡（词）就在段挂好后找到那张卡、滚到、亮 1.5 秒；命中整栏、回车时段标题亮一下。
   */
  function 跳到(key: string, o: { 词?: string | null; 锚?: string; 项id?: string; 闪?: boolean; 平滑?: boolean } = {}) {
    if (!段们.includes(key)) return; if (o.平滑) 记一次使用("settings-nav");
    set强挂((m) => (m.has(key) ? m : new Set(m).add(key))); 不守了();
    set选组(段组(key)); set高亮(key);
    锁到.current = 此刻() + (o.平滑 ? 1000 : 5000); // 地址指过来的（含后退回来）：内容晚撑开、浏览器还原滚动会把页面带偏，5 秒内没人动过就不让高亮跟着跑
    我写的栏.current = key;
    // B5：保留 ?as= 等其他参数；点到具体某一项时地址带 #<set-id>，没有就清掉旧的 #
    const 参 = new URLSearchParams(window.location.search);
    参.set("tab", key);
    const 项id = o.项id ?? (o.锚 && !o.锚.startsWith("seg.") ? o.锚 : null);
    window.history.replaceState(null, "", `${pathname}?${参.toString()}${项id ? `#${项id}` : ""}`);
    // 要落到某张卡里「先切一下」的项（企业选项的哪一类）：已挂载的听这个事件，还没挂的挂上后读地址栏的 #
    if (项id) window.dispatchEvent(new CustomEvent(跳到项事件, { detail: 项id }));
    定时们.current.forEach((t) => window.clearTimeout(t));
    const 段 = () => document.getElementById(key);
    /** 搜索 / # 指到具体某一项后记着它：后面几次「对齐」按它居中，不再把页面拉回段顶（12-09 3703：开关卡在组织架构段下面 2000px，被拉回段顶、高亮落在屏外） */
    let 目标行: HTMLElement | null = null;
    const 起 = 人动次.current; // 晚到的对齐会把人从刚滚到的位置拉走（刚进页就切组被拦、点「留下」回不到原处）
    const 对齐 = (行为: ScrollBehavior) => {
      if (人动次.current !== 起) return;
      if (目标行?.isConnected) {
        const r = 目标行.getBoundingClientRect();
        // 不只在屏外才拉：窄宽下上面的卡晚撑开，目标行会被推到屏下半截（差几百 px 仍「在屏内」），偏离居中超过 1/4 屏高也拉回
        const 偏 = Math.abs((r.top + r.bottom) / 2 - window.innerHeight / 2);
        if (r.top < 0 || r.bottom > window.innerHeight || 偏 > window.innerHeight / 4) 目标行.scrollIntoView({ block: "center", behavior: "instant" });
        return;
      }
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
      else { [100, 400, 900].forEach((t) => 隔(t, () => 对齐("instant"))); if (!o.锚 && !o.词) [2000, 4000].forEach((t) => 隔(t, () => { if (Date.now() < 锁到.current) 对齐("instant"); })); }
      const 锚 = o.锚;
      if (锚 && !锚.startsWith("seg.")) {
        let 次 = 0;
        const 找 = () => {
          const el = 段();
          const 行 = el?.querySelector<HTMLElement>(`[data-set-id="${锚}"]`);
          if (行) { const 块 = 行.closest<HTMLElement>(".org-rule") ?? 行; 目标行 = 块; 块.scrollIntoView({ block: "center", behavior: "instant" }); 闪(块, "set-hit2", 2000); [400, 900, 1600].forEach((t) => 隔(t, () => 对齐("instant"))); return; }
          if (++次 < 10) 隔(150, 找);
          else if (el && o.闪) 闪(el, "set-flash", 1600);
        };
        隔(150, 找);
      } else if (o.词) {
        const 词 = o.词;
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

  /**
   * B4：离开当前组（切组、点搜索结果跳到别的组）时，页面上有没存的改动先问一句「有 N 处没保存」。
   * 没存数 来自各块用 useDirtyMark 登记的；同一组内跳不问（那一块还在页上）
   */
  const [待跳, set待跳] = useState<{ key: string; o: Parameters<typeof 跳到>[1] } | null>(null);
  /** 离开设置页（点左栏 / 页内链接去业务页）被拦下时记着要去哪；「放弃并离开」才真去 */
  const [待去, set待去] = useState<string | null>(null);
  const 导航 = useNavGo();
  /** 提示出现前看到哪，点「留下」回到那里：要在拦下时记（提示一插进正文，滚动位置就跟着变了）；提示已开着不重记 */
  const 提示Ref = useRef<HTMLDivElement>(null), 原处 = useRef({ 页: 0, 正文: 0 });
  const 记原处 = () => { if (!提示Ref.current) 原处.current = { 页: window.scrollY, 正文: 正文.current?.scrollTop ?? 0 }; };
  const 留下 = () => { const { 页, 正文: 内 } = 原处.current; flushSync(() => { set待跳(null); set待去(null); }); window.scrollTo?.({ top: 页, behavior: "instant" }); 正文.current?.scrollTo?.({ top: 内, behavior: "instant" }); };
  /** 真跳了返回 true；被离开提示拦下返回 false */
  function 去(旧: string, o: Parameters<typeof 跳到>[1] = {}): boolean {
    const key = 实段(旧, 段们) ?? 旧;
    if (!只开关 && 段组(key) !== 当前组 && 没存数() > 0) { 记原处(); set待跳({ key, o }); return false; }
    set待跳(null); set待去(null); 跳到(key, o);
    return true;
  }

  useEffect(() => { 去Ref.current = 去; });

  /*
    左栏（和页内任何链接）跳到别的页面：Next 软导航不触发 beforeunload，要自己拦。有没存的改动时，点到站内别的路径的链接先拦下、弹同一条离开提示；
    「放弃并离开」清掉没存的再走 useNavGo 的 push。同页的 #锚点 / ?tab= 链接、新开窗口、带修饰键的点击不拦（?tab= 走下面的 effect）
  */
  useEffect(() => {
    const 拦 = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || 没存数() <= 0) return;
      const a = (e.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      let u: URL;
      try { u = new URL(a.href, window.location.href); } catch { return; }
      if (u.origin !== window.location.origin || u.pathname === window.location.pathname) return;
      e.preventDefault(); e.stopPropagation(); 记原处(); set待跳(null);
      set待去(u.pathname + u.search + u.hash); 拦左栏(a);
    };
    document.addEventListener("click", 拦, true);
    return () => document.removeEventListener("click", 拦, true);
  }, []);

  /** 「去保存」：留在本组，滚到真正脏的那张卡（useDirtyMark 标的 data-dirty-key），没标到才退回第一张还能点保存的卡；并高亮 */
  function 去保存() {
    set待跳(null); set待去(null);
    let 卡: HTMLElement | undefined;
    for (const k of 脏键们()) {
      卡 = document.querySelector<HTMLElement>(`[data-dirty-key="${k}"]`) ?? undefined;
      if (卡) break;
    }
    if (!卡) {
      const 卡们 = Array.from(document.querySelectorAll<HTMLElement>(".set-sec .ant-card"));
      卡 = 卡们.find((c) => Array.from(c.querySelectorAll<HTMLButtonElement>("button")).some((b) => !b.disabled && (b.textContent ?? "").replace(/\s/g, "").includes("保存")));
    }
    if (卡) { 卡.scrollIntoView({ block: "center", behavior: "smooth" }); 闪(卡, "set-hit", 1500); }
  }

  /* 离开提示出现时：滚进视口、焦点给主按钮「去保存」（键盘和读屏马上够得到） */
  useEffect(() => {
    if (!(待跳 || 待去) || !提示Ref.current) return;
    提示Ref.current.scrollIntoView({ block: "nearest" });
    提示Ref.current.querySelector<HTMLButtonElement>('[data-testid="set-leave-back"]')?.focus();
  }, [待跳, 待去]);

  /* B4：有没存的改动时挂 beforeunload（关页、刷新出浏览器自带的离开提示），没有就不挂 */
  const [有没存, set有没存] = useState(false);
  useEffect(() => {
    const 取消 = 订阅没存(() => set有没存(没存数() > 0));
    // 订阅前子组件已挂载即脏的：把外部登记表同步进来
    // eslint-disable-next-line react-hooks/set-state-in-effect
    set有没存(没存数() > 0); // 订阅前子组件已挂载即脏的，补一次
    return 取消;
  }, []);
  /* 离开提示开着时没存数变 0（去保存存完了 / 改回原样）：提示自动收起 */
  useEffect(() => {
    if (有没存) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    set待跳(null); set待去(null);
  }, [有没存]);
  useEffect(() => {
    if (!有没存) return;
    const 拦 = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", 拦);
    return () => window.removeEventListener("beforeunload", 拦);
  }, [有没存]);

  /* B5：地址带 #<set-id>（注册表的 id 或锚）时，直接定位到那一项；进页时认一次，地址栏改 # 再认一次 */
  useEffect(() => {
    const 认 = (e?: Event) => {
      // 页内「去设置」、场景包「去看」给的是注册项 id；进页和改 # 读地址栏
      const id = (e as CustomEvent<string> | undefined)?.type === 去设置事件 ? (e as CustomEvent<string>).detail : decodeURIComponent(window.location.hash.slice(1));
      if (!id) return;
      const 项 = 注册表按id.get(id) ?? 设置项们.find((x) => x.锚 === id);
      if (!项) return;
      const 栏 = [项.段, ...(项.也在段 ?? [])].map((k) => 实段(k, 段们)).find(Boolean);
      // 走 去（离开提示那一道）：别组有没存的改动时先问一句；监听只挂一次，经 ref 拿最新的 去
      if (栏) 去Ref.current?.(栏, { 锚: 项.锚, 项id: id, 闪: true });
    };
    认();
    window.addEventListener("hashchange", 认); window.addEventListener(去设置事件, 认);
    return () => { window.removeEventListener("hashchange", 认); window.removeEventListener(去设置事件, 认); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ?tab= 进页、或页内别处软导航到 设置页并带上 tab 参数又指了一次：滚到那段。没写 tab = 停在页顶 */
  useEffect(() => {
    if (写明的栏 === 我写的栏.current) return;
    // 带 # 进页：# 对应的注册项有本身份在场的段、且与写明的栏不同，就让 # 说了算（第一个 effect 已按 # 去了）
    if (typeof window !== "undefined" && window.location.hash) {
      const hid = decodeURIComponent(window.location.hash.slice(1));
      const 项 = hid ? (注册表按id.get(hid) ?? 设置项们.find((x) => x.锚 === hid)) : undefined;
      const 栏 = 项 ? [项.段, ...(项.也在段 ?? [])].map((k) => 实段(k, 段们)).find(Boolean) : undefined;
      if (栏 && 栏 !== 实段(写明的栏 ?? "", 段们)) { 我写的栏.current = 写明的栏; return; }
    }
    const 点 = 落点(写明的栏, 段们);
    const 落 = 点?.段 ?? null;
    我写的栏.current = 写明的栏;
    // 别组有没存的改动：不直接切，弹离开提示（放弃并离开才去；留下 = 留在当前组，地址栏已变不再重复触发）
    if (点 && 点.组 !== 当前组 && 没存数() > 0) {
      const 首 = 落 ?? 组内段(点.组)[0]?.key;
      if (首) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 地址栏（外部状态）同步进页面
        记原处(); set待跳({ key: 首, o: {} });
        // 软导航被拦：地址栏先还原成当前这一段，「留下」才名副其实（放弃并离开时 跳到 会再写一次）
        if (当前) { const 参 = new URLSearchParams(window.location.search); 参.set("tab", 当前); window.history.replaceState(null, "", `${pathname}?${参.toString()}`); 我写的栏.current = 当前; }
        return;
      }
    }
    // URL 变了要切组、滚到对应段并挂载它：这是在把外部（地址栏）状态同步进页面，必须在 effect 里
    // 只写了组 key：切到那一组，停在页顶
    if (点 && !点.段) set选组(点.组);
    if (落) 跳到(落);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [写明的栏]);

  /* 往下滚时左目录高亮跟着变：看「视口上沿往下 35%」这条带里最靠前的段 */
  const 段序 = 摆段.map((x) => x.key).join(",");
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const 在带里 = new Set<string>();
    const 算 = 补算.current = () => {
      if (Date.now() < 锁到.current) return;
      const 第一个 = 段序.split(",").find((k) => 在带里.has(k)); if (第一个) { set高亮(第一个); 记一项("/settings", `/settings?tab=${第一个}`); }
    };
    const io = new IntersectionObserver((es) => {
      for (const e of es) {
        const k = (e.target as HTMLElement).dataset.setSec ?? ""; if (e.isIntersecting) 在带里.add(k); else 在带里.delete(k);
      }
      算();
    }, { rootMargin: "-96px 0px -65% 0px" });
    段序.split(",").forEach((k) => { const el = document.getElementById(k); if (el) io.observe(el); }); return () => io.disconnect();
  }, [段序]);

  const 子名 = (k: string) => { const h = 项命中.find((y) => 实段(y.段, 段们) === k); return h ? (h.命中 === "别名" ? h.项.别名.find((a) => a.toLowerCase().includes(词)) ?? h.项.名 : h.项.名) : ""; };
  const 栏名 = (k: string) => 目录.find((x) => x.key === k)?.label ?? k;
  /** 从搜索结果过去：滚到那一项（弹窗里的项滚到入口）并亮 2 秒 */
  const 搜着去项 = (h: 搜到项) => 去(h.段, { 锚: h.项.锚, 项id: h.项.id, 闪: true });
  const 搜着去 = (x: (typeof 目录)[number], 闪: boolean) => 去(x.key, { 闪 });
  /** 搜索时左栏只列短名单；平时列 6 组，当前组底下展开它的段 */
  const 分好组: [string, string, typeof 目录][] = 搜着 ? [["", "", 搜到的]] : 有的组.map((g) => [g.key, g.名, g.key === 当前组 ? 组内段(g.key) : []]);
  const 渲段 = useSegList(摆段, 目录, 有没存);

  return (
    <>
      {/* set-box 只为让下面按「正文实际多宽」排（settings.css）：1024 宽 + AI 栏常驻时正文只剩约 420px，按窗口宽度判断还是两栏，设置内容被挤成 150px 一条（10-19 排版闸门） */}
      <div className="set-box">
      <div className="set set-frame">
        <header className="set-top">
          <SettingsBack />
          <PageHead 副题明写 title="设置" subtitle={`${企业版 ? `${身份名}${只个人 || 只读 ? " · 灰掉的只能看" : ""}` : "成员、AI 与业务配置"} · ${timeZone ? "业务日期按北京时间（UTC+8）" : "业务日期按本机时区"}`} />
          <input
            className="set-search"
            type="search"
            value={搜}
            onChange={(e) => set搜(e.target.value)}
            onKeyDown={(e) => {
              // 回车直达第一个结果：命中具体那一项滚到那张卡、卡亮一下；命中整栏回到正文顶、正文亮一下
              if (e.key === "Enter" && 搜着) { if (项命中[0]) 搜着去项(项命中[0]); else if (栏命中[0]) 搜着去(栏命中[0], true); }
            }}
            placeholder="搜索设置项…"
            aria-label="搜索设置"
          />
        </header>
        <nav ref={右边还有} className="set-nav" role="tablist" aria-orientation="vertical" aria-label="设置分类">
          {/* 筛选：只留开关类的项（各栏里能拨的开关）；没写词时列出全部开关，点结果直达那张卡 */}
          <label className="set-only-row"><span>只看开关</span><button type="button" role="switch" className="set-mini-sw" aria-checked={只开关} aria-label="只看开关" data-testid="set-only-switch" onClick={() => set只开关((v) => !v)} /></label>
          {搜着 && 项命中.length === 0 && 栏命中.length === 0 && <div className="set-nav-empty">暂无此设置</div>}
          {项命中.slice(0, 60).map((h) => (
            <button key={h.项.id} type="button" className="set-nav-i set-nav-item" data-set-hit={h.项.id} onClick={() => 搜着去项(h)}>
              <b>{h.项.名}</b>
              <span>{栏名(实段(h.段, 段们) ?? h.段)} › {h.命中 === "别名" ? h.项.别名.find((a) => a.toLowerCase().includes(词)) ?? h.项.名 : h.项.名}{h.项.位置 ? `（${h.项.位置}）` : ""}{h.只能看 ? "（只能看）" : ""}{h.提示 ? ` · ${h.提示}` : ""}</span>
            </button>
          ))}
          {分好组.map(([组key, 组名, 项]) => (
            <div key={组key || "搜"} className="set-nav-g" data-set-group={组key || undefined}>
              {/* 搜索时不摆组：那时人要的是一份短名单，不是结构。组是切页按钮（一组一页） */}
              {!搜着 && (
                <button
                  type="button"
                  id={`set-grp-${组key}`}
                  className="set-nav-i set-nav-grp"
                  aria-current={组key === 当前组 ? "true" : undefined}
                  onClick={() => { const 首 = 组内段(组key)[0]; if (首 && 去(首.key)) { window.scrollTo?.({ top: 0 }); 正文.current?.scrollTo?.({ top: 0 }); } }}
                >
                  {组图标[组key]}<b>{组名}</b>
                </button>
              )}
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
              onClick={() => (搜着 ? 搜着去(x, false) : 去(x.key, { 平滑: true }))}
            >
              <b>{x.label}</b>
              {搜着 && <span>{栏命中.includes(x) ? x.说明 : `${x.label} › ${子名(x.key)}`}</span>}
            </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="set-body" ref={正文}>
          {只读 && (
            <div className="set-ro" role="note"><LockOutlined aria-hidden />{回收站 ? "你是只读管理员 · 回收站副手，可查看和恢复：业务数据能看全部、不能改；后台设置只有系统管理员能进。" : "你是只读管理员：业务数据能看全部、不能改；后台设置只有系统管理员能进。"}</div>
          )}
          {(待跳 || 待去) && (
            <div ref={提示Ref} className="set-leave" role="alertdialog" aria-label="有没保存的改动" data-testid="set-leave-guard">
              有 {没存数()} 处没保存，现在离开{待去 ? "设置页" : "这一组"}会丢掉。
              {/* 钮和次序照底部保存条：次要在左、主按钮在右 */}
              <span className="set-leave-acts">
                <Button data-set-id="business.act.savebar" data-testid="set-leave-stay" onClick={留下}>留下</Button>
                <Button data-set-id="business.act.savebar" data-testid="set-leave-drop" onClick={() => { const t = 待跳, h = 待去; 清没存(); set待跳(null); set待去(null); if (t) 跳到(t.key, t.o); else if (h) { 补左栏去(h); 导航.push(h); } }}>放弃并离开</Button>
                <Button data-set-id="business.act.savebar" type="primary" data-testid="set-leave-back" onClick={去保存}>去保存</Button>
              </span>
            </div>
          )}
          <浮条在.Provider value>
          <SwitchLastProvider 开={企业版 && isAdmin}>
          {渲段.map(({ 段: x, 藏 }) => (
            <section key={x.key} id={x.key} hidden={藏} data-set-sec={x.key} data-set-id={`seg.${x.key}`} className="set-sec" aria-labelledby={`set-h-${x.key}`}>
              <div className="set-sec-top"><h2 id={`set-h-${x.key}`} className="set-sec-h">{x.label}</h2><段头位 段={x.key} /></div>
              {x.说明 && <p className="set-sec-sub">{x.说明}</p>}
              <div className="set-sec-main"><ViewOnlyArea 段={x.key}><LazySeg 强={强挂.has(x.key)}><SegBoundary 栏={x.key}>{x.children}</SegBoundary></LazySeg></ViewOnlyArea></div>
            </section>
          ))}
          </SwitchLastProvider>
          </浮条在.Provider>
          <SaveBar />
          {只开关 && 摆段.length === 0 && <p className="muted set-only-empty" data-testid="set-only-empty">没有匹配的开关</p>}
        </div>
      </div>
      </div>
    </>
  );
}
