"use client";

import type { 粘贴开关键 } from "@/lib/enterprise/paste-switches";
import type { 起算时刻们 } from "@/lib/enterprise/since-readonly";
import { type 组织部门 } from "@/lib/enterprise/org-tree";
import { type 规则名 } from "@/lib/enterprise/rules-table";
import type { 免打扰时段 } from "@/lib/enterprise/quiet-hours";
import { type 字段配置 } from "@/lib/enterprise/field-perm-table";
import { type 改权限配置 } from "@/lib/enterprise/edit-perm-table";
import { type 分配情况, type 回收上限块, type 回收暂停成员 } from "../leads/assign-actions";
import { type 历史起算 } from "./HistoryFromRow";
import { Card } from "antd";
import StatsStartRow from "./StatsStartRow";
import OrgRulesCard from "./seg/OrgRules";
import FeatureSwitchesCard, { type 功能开关键 } from "./seg/FeatureSwitches";
import LeadAssignSeg, { 市场成员说明 } from "./seg/LeadAssignSeg";
import LeadSteps, { type 线索插槽 } from "./seg/LeadSteps";
import OrgSyncSeg from "./seg/OrgSyncSeg";
import FieldPermCard from "./seg/FieldPerm";
import ListColsCard from "./seg/ListCols";
import type { 列表默认列配置 } from "@/lib/enterprise/list-cols-table";
import EditPermCard from "./seg/EditPerm";
import TrashHelpersCard from "./seg/TrashHelpers";
import InvoiceMarkersCard from "./seg/InvoiceMarkers";
import FinancePeopleCard, { type 指定人卡数据 } from "./seg/FinancePeople";
import FeeAlgoCard from "@/components/FeeAlgoCard";
import type { 费用设置数据 } from "@/lib/project/fee-settings";
import OrphanReviewerCard from "./seg/OrphanReviewer";
import { useOrgShared } from "./seg/org-shared";

export type 组织架构 = {
  /** 超时自动转的两个起算时刻（只读，服务端排成北京时间；没给 = 不显示） */
  起算时刻?: 起算时刻们;
  部门: 组织部门[];
  /** 在职的人；managerId = 手填的直属上级（停用了的当没填） */
  成员: { id: string; name: string; deptId: string | null; bizRole: string; line: string | null; managerId: string | null; dottedManagerId: string | null }[];
  能改: boolean;
  /** 账号管理员：总管理、管理员两个角色只有老板能给、能动 */
  是老板: boolean;
  /** 本人是总管理但被勾了「不管设置」：只看，提示换一句 */
  不管设置?: boolean;
  /** 每条组织规则的开关：除了 默认开的规则（市场复核、超时自动转）默认开，别的默认都关 */
  规则开着: Record<规则名, boolean>;
  /** 「角色 × 字段」表，只有和默认（能改）不一样的格 */
  字段权限: 字段配置;
  /** 字段权限表这个人能不能改：null = 能改，否则是「只有……能改」那句（按「后台设置谁能改」） */
  字段权限挡: string | null;
  /** 各列表给各角色设的默认显示列（1214A）；没设过 = {}。能不能改看 能改（系统管理员） */
  列表默认列?: 列表默认列配置;
  /** 「后台设置谁能改」表，只有存过的项；没存的项 = 默认建议 */
  改权限: 改权限配置;
  /** 「线索分配」那一屏：规则关着、或者这个人什么都看不到 = null */
  线索分配: 分配情况 | null;
  /** 回收次数上限设置块（E-926）：null = 不摆 */
  回收上限?: 回收上限块 | null;
  /** 「线索分配」规则关着时：被暂停、我能确认恢复的成员（暂停照样生效）；规则开着 = null */
  回收暂停们?: 回收暂停成员[] | null;
  /** 规则开着时：不在「线索分配」表里（不是销售）却被暂停的成员 */
  表外暂停们?: 回收暂停成员[];
  /** 规则「线索分配和配额」里的「不设配额（人人参与、不限额）」开着没（10-30）；规则关着 = null */
  线索不设配额?: boolean | null;
  /** 没开通每人每月限额（付费，T-0834）：组织规则、谁能改设置里不出现「配额」字样 */
  没限额?: boolean;
  /** 免打扰现在的起止（T-0469）；不给 = 不摆这一行 */
  免打扰时段?: 免打扰时段;
  /** 豁免（T-0737）：授权含不含、每人每月几次 */
  豁免?: { 可用: boolean; 次数: number };
  /** 四个单键开关现在开着没（市场判定、扫库检测、重复咨询沉睡分配、待认领提醒；原「开关总览」里的入口）；不是企业版 / 读不到 = 不摆 */
  功能开关?: Record<"market_judge" | "scan_detect" | "repeat_sleep_assign" | "pending_claim_remind" | "pool_by_line" | "create_roles" | "coach_scope" | "stop_clock" | 粘贴开关键, boolean> | null;
  /** 「新建客户限角色」打开后会不能新建的在用成员 id（现在能新建、角色里没有销售 / 渠道运营 / 项目运营；1212A-71，开关旁显示人数和名单）。不能改的人 / 不是企业版没有 */
  新建限角色待拦ids?: string[];
  /** 销售教练「带哪些人」名单（6.3，coach-scope.ts）：{教练 id: 被设的人 id[]}；不能改的人 / 不是企业版没有 */
  教练范围名单?: Record<string, string[]>;
  /** 已停用的账号（教练名单里可以选，要看谁就把谁设进来；E-1220）。不能改的人 / 不是企业版没有 */
  教练范围停用们?: { id: string; name: string; /** 停用前存着的业务角色（空 = 没存角色；能不能进新选项由 能加进教练名单 判，T-0450 / 152） */ 角色们?: string[] }[];
  /** 粘贴直写：库里开着但授权没含（实际不起作用，功能开关卡显示关并标「授权未含」；同 main 原开关总览） */
  直写授权未含?: boolean;
  /** 接收日历（付费）库里开了、授权文件没含 → 显示关并标「授权未含」 */
  接收日历授权未含?: boolean;
  /** 自动分配（付费，T-0577）同上 */
  自动分配授权未含?: boolean;
  /** 财务板块：首款、结清没齐时拦还是只提醒（finance-board/settings.ts） */
  财务两道拦?: import("@/lib/project/finance-board/settings").设置页拦法;
  /** 库里开着、授权文件没含的全部功能开关（T-0810）：显示关并标「授权未含」 */
  授权未含们?: 粘贴开关键[];
  /** 「超时未跟进自动转」旁的「历史数据起算日期」和生效时刻（E-572） */
  历史起算?: 历史起算;
  /** 「数据核算起始时间」（T-0220，北京日期）；null = 不启用 */
  统计起算?: string | null;
  /** 组织规则「市场部门」（10-31）：设了的部门编号；null = 没设，按名字带「市场」的部门和下级 */
  市场部门?: string[] | null;
  /** 逐人设的市场成员（11-01）：用户编号；部门不在市场部门也算 */
  市场单设?: string[];
  /** 只看某人（V3.5.1）：{本人: 那个人}，本人只看那个人建的、负责的 */
  只看某人?: Record<string, string>;
  /** 只看某人里「那个人」已停用的（T-0676）：设置照留，抽屉里显示「名字（已停用）」，不显示成编号 */
  只看某人停用?: { id: string; name: string }[];
  /** 回收站副手（V3.5.1）：系统管理员之外能看、能恢复回收站的人 */
  回收站副手?: string[];
  /** 无主线索复核人（11-18）：市场复核找不到建的人、客户创建人那两条链时由他复核；null = 没设，交系统管理员 */
  无主线索复核人?: string | null;
  /** 可标已开票（12-15 第三批）：系统管理员之外能勾项目「已开票」的人；取消：30 天内财务和系统管理员都能，过 30 天只有系统管理员 */
  /** 财务板块开着才有（T-1056）：三份名单的卡替掉下面「可标已开票」那张 */
  财务指定人?: 指定人卡数据;
  可标已开票?: string[];
  /** 能进「可标已开票」名单的人（E-373 ②：系统管理员和开票列表财务（E-618 按人写死），服务端 permissions.ts 能进开票名单 算好）；不在里面的不出现在下拉，已在名单里的标「不能标，请去掉」 */
  可标已开票候选?: string[];
  /** 名单里已停用（离职）的人：照留一项标「已停用，请去掉」，保存不拦（收回由系统管理员手动去掉） */
  可标已开票停用?: { id: string; name: string }[];
  /** 「财务管理」开着（金额第一刀·界面）：这张名单卡改叫「财务名单」并写清他们还能填结算金额、确认；关着一个字不动 */
  财务管理开?: boolean;
  /** 「可开票金额」卡的数据（1217A-196）：「财务管理」开着才有；关着不传，这张卡不摆 */
  费用设置?: 费用设置数据;
};

/** 组织架构这份数据拆在几段里摆（整合方案-1207c 2-2）；不给 段 = 全摆（老用例） */
export type 组织段 = "members" | "visibility" | "editwho" | "duties" | "feishu" | "lead" | "project" | "comm" | "recycle" | "commission" | "ai";

/** 「线索分配」一段另走 LeadSteps（5 步，T-1090） */
/** 每段摆哪几条组织规则（卡名）、哪几个功能开关 */
const 分段: Record<组织段, { 规则?: [string, 规则名[]]; 开关?: 功能开关键[] }> = {
  lead: {},
  visibility: { 规则: ["看客户的规则", ["按组织看客户", "字段权限", "共享确认"]], 开关: ["coach_scope"] },
  comm: { 规则: ["沟通规则", ["无意义沟通拦", "WhatsApp要手机号"]] },
  feishu: { 开关: ["feishu_inbound", "feishu_notice_card"] },
  ai: { 开关: ["paste_direct_write", "paste_confirm_first", "paste_autofill", "paste_autoadvance", "script_library", "recording_star"] },
  recycle: { 开关: ["pending_claim_remind", "pool_by_line"] },
  project: { 开关: ["multi_contract"] },
  commission: { 开关: ["finance_mgmt", "finance_board", "invoice_ocr", "payment_fx", "settle_pick", "settle_base_off"] },
  members: { 开关: ["bulk_transfer", "attach_usage", "onboarding_guide"] },
  editwho: {},
  duties: {},
};

export default function OrgTab({ value, 段, 插槽 }: { value: 组织架构; 段?: 组织段; 插槽?: 线索插槽 }) {
  const ctx = useOrgShared(value);
  const { 后果框, 提示条 } = ctx;
  const 在 = (s: 组织段) => !段 || 段 === s;
  const 分 = 段 ? 分段[段] : undefined;
  if (段 === "lead") return (
    <div className="org-tab">
      {后果框}
      {提示条}
      <LeadSteps ctx={ctx} {...插槽} />
    </div>
  );
  return (
    // minmax(0, 1fr)：不让 nowrap 的表格把整页撑宽，表格在各自卡片里横向滚动
    <div className="org-tab">
      {后果框}
      {提示条}
      {(!段 || 分?.规则) && <OrgRulesCard ctx={ctx} 题={分?.规则?.[0]} 只={分?.规则?.[1]} />}
      {(!段 || 分?.开关) && <FeatureSwitchesCard ctx={ctx} 只={分?.开关} />}
      {在("members") && value.统计起算 !== undefined && (
        <Card title="数据统计" data-testid="org-stats-card">
          <StatsStartRow 日期={value.统计起算} 能改={ctx.能改} />
        </Card>
      )}
      {在("lead") && <><LeadAssignSeg ctx={ctx} /><市场成员说明 ctx={ctx} /></>}
      {在("feishu") && <OrgSyncSeg ctx={ctx} />}
      {在("visibility") && <FieldPermCard ctx={ctx} />}
      {在("visibility") && <ListColsCard ctx={ctx} />}
      {在("editwho") && <EditPermCard ctx={ctx} />}
      {在("duties") && <TrashHelpersCard ctx={ctx} />}
      {在("duties") && (value.财务指定人 ? <FinancePeopleCard ctx={ctx} 数据={value.财务指定人} /> : <InvoiceMarkersCard ctx={ctx} />)}
      {在("commission") && value.费用设置 && <FeeAlgoCard 数据={value.费用设置} 能改={ctx.能改} />}
      {在("lead") && <OrphanReviewerCard ctx={ctx} />}
    </div>
  );
}
