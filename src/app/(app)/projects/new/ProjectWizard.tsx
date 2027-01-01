"use client";

import FollowContactAsk, { useContactAsk } from "@/components/FollowContactAsk";
import ReceiveOffNotice, { 向导提前拦负责人 } from "@/components/ReceiveOffNotice";
import { 下一步选择器属性, 几天后默认钟点 } from "@/lib/project-core/next-step-picker";
import { 选择器取值 } from "@/lib/project-core/next-step-time";
import { Fragment, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { useShellNavGo } from "@/lib/nav-pending";
import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import { Alert, AutoComplete, Button, ConfigProvider, Grid, Input, InputNumber, Modal, Select, Space, Switch, Tag } from "antd";
import { CheckOutlined, MinusCircleOutlined, PlusOutlined } from "@/components/icons";
import DatePicker from "@/components/BusinessDatePicker";
import { PageHead } from "@/components/ui";
import { useBusiness } from "@/lib/business-client";
import { 离开记录去哪 } from "@/lib/record-from";
import { useMe, 默认负责人 } from "@/lib/me-client";
import { 撤未提交, 登记未提交 } from "@/lib/swap-guard";
import { 草稿全名, 读草稿, 存草稿, 清草稿, 有内容 } from "@/lib/form-draft";
import { DraftHint } from "@/components/FormDraft";
import { 跟进类型们 } from "@/lib/constants";
import FollowMethodSelect, { useHabitDefault } from "@/components/FollowMethodSelect";
import { 对得上的方式 } from "@/lib/follow-method";
import { 币种选项, 默认币种 } from "@/lib/currency";
import { 置顶, type 常用项 } from "@/lib/enterprise/recent-pick";
import { 金额格式 } from "@/lib/money-input";
import { 成员选项, 独自一人, dayjs, type 可选成员 } from "@/lib/utils";
import { 外贸精简 } from "@/lib/business-config";
import { 没记的, 清掉记了的, type 记哪几样 } from "./slots/market-unrecorded";
import { 项目名上限, 备注上限, 占位名提示 } from "@/lib/project/wizard"; import { 是缺手机号, 领给别人补号话, 重复咨询补号话 } from "@/lib/enterprise/wa-need-phone-text";
import { 显示节点名, 企业版字典 } from "@/lib/project-core/stage-dict";
import { 是占位值 } from "@/lib/project/required";
import { 有效线索节点, 建档不能过线索验证 } from "@/lib/project/stage-gates";
import { 下一步文字上限 } from "@/lib/project-core/project-fields";
import { checkDuplicate, 推荐人候选, type DuplicateHit } from "../../customers/actions";
import { 渠道触点们, 客户介绍触点, 新建来源还差 } from "@/lib/enterprise/touchpoint";
import { 向导查号码, 向导查客户名, type 查号码结果 } from "../../customers/number-actions";
import { 不算提交 } from "@/lib/stale-submit";
import type { 名撞结论, 撞号露出 } from "@/lib/enterprise/dupe-ledger";
import QuickInput from "./quick-input"; import { 打字把手 } from "./quick-handle"; import QuickPopup from "./quick-popup"; import AttachEntry, { 我名下入口, 我名下几位 } from "./AttachEntry";
import 本人另建 from "./OwnNotSame"; import { useMove换公司, 带人条 } from "./ChangeCompany";
import PoolSameNameEntry from "./PoolSameNameEntry";
import { 并入企业查号, 并入联系人电话, 并进当前稿, 提交用稿, 取当前号们 } from "./wizard-merge-phone"; import { 跟名写稿, 跟全, 跟着客户名, 撤跟名, 待补全名, 重跟 } from "./wizard-name";
import { 向导能选类型, 带进联系人, 号码类型叫法, 二次新建已转审批话 } from "@/lib/enterprise/contact-format";
import { 每人最多号码, 内置号码种类, 号码上限, 联系人姓名问题 } from "@/lib/enterprise/customer-v2";
import { 线索号码种类 } from "@/lib/agent/proposals";
import ChannelPicker, { type 可选渠道 } from "@/components/ChannelPicker";
import WizardCustomerAddress, { 向导客户地址值, type 向导客户地址 } from "./WizardCustomerAddress";
import SameNumberEntry, { 去符号 } from "./SameNumberEntry";
import NumberVerdict, { 撞号键们 } from "./NumberVerdict";
import { 判定表单, type 提交结果, type 槽句柄 } from "./new-form-state";
import PoolClaimSales, { 有要存的 } from "./slots/PoolClaimSales";
import PoolClaimMarket from "./slots/PoolClaimMarket";
import OwnCustomer from "./slots/OwnCustomer";
import { 新提交号, 认出要带, 还原老带, 剩下的稿, 只记沟通时手填的, 剩下的项目, 记到现有项目, 记到哪个, 回复换话, 换提交号 } from "./wizard-t1214"; import { useWizardNoReach } from "./useWizardNoReach"; import { NoReachField } from "@/components/NoReachField";
import { 建档向导, 建档只建客户 } from "../actions";
import { 搜客户, type 可挑客户 } from "../../customers/[id]/pick";
import { 给客户建项目, 领取并保存, 建项目带走的项目, 新项目分配数据 } from "../../customers/[id]/project-actions";
import { useCarryConfirm } from "@/components/customer/useCarryConfirm";
import { 指定选项, 方向可指定 } from "@/lib/enterprise/designate-options";
import type { 指定候选表 } from "@/lib/enterprise/assign-direction-pick-core";
import { useCreateLineLock } from "@/components/use-line-lock";
import { useSameLineOwner } from "../../customers/use-same-line-owner";
import { 线下拉选项, 两条线, 分配说明, 业务线必填, 客户业务线必填, 建议业务线, 所在地预填, 所在地提示, 新客户分配方式们, 新客户默认分配方式 } from "@/lib/enterprise/assign-line";
import { 区域分配说明, 默认分配方向, 方向来源说明 } from "@/lib/enterprise/customer-region";
import type { 线 } from "@/lib/enterprise/lead-assign";
import AddressInput, { 空地址 } from "@/components/AddressInput";
import { 详细地址上限, 详细地址提示 } from "@/lib/project/profile-rules";
import { 没业务角色不能新建话 } from "@/lib/enterprise/permissions";
import { 动作出错话 } from "@/lib/stale-deploy";
import { useWizardDraftRef } from "./useWizardDraftRef";
import { 格里该聚焦的, hasVisibleText } from "@/lib/form-validation";
import { 找字段, type 字段对照 } from "@/lib/form-reject";
import { 滚法 } from "@/lib/reduced-motion";
import { useScrollErr } from "@/lib/use-scroll-err";
import type { 多的号, 稿 } from "./wizard-draft-type";
import ReplyWindowInput from "@/components/ReplyWindowInput";
import AssignReplyHint from "@/components/AssignReplyHint"; import { 回复晚于回收, 北京墙钟转时刻, 认定时分配, 分配晚于回复 } from "@/lib/project-core/time-fields";
import ScheduleAssignInput from "@/components/ScheduleAssignInput";
import { 判定格们 } from "@/components/MarketJudgeFields";
import { 终止确认话 } from "@/lib/enterprise/market-judge-core";
import { 判定交, 判定还差, 判显值, 市场分配选项, 选分配后, type 判定稿 } from "@/lib/enterprise/market-judge-ui";
import { 选沟通附件, 传沟通附件 } from "@/components/FollowAttachments";
import { 附件of } from "@/lib/follow-attach-kind"; import { 提醒未计入 } from "@/components/NotCountedTag";
import FollowMeaningLine from "@/components/FollowMeaningLine";
import { useFollowJudge } from "@/components/useFollowJudge";
import { 问单位名再存 } from "@/components/unit-name-confirm";
import { 全称提示, 全称像人名, 像人名提示, 名称框提示, 新建客户名必填话, 客户名写单位话 } from "@/lib/enterprise/fullname-hint";
import { 只是限时句 } from "@/lib/enterprise/claim-prompt-text"; import { InfoTip, WhyOff } from "@/components/SchemeC";
import QuickDays from "@/components/QuickDays"; import { 真回车 } from "@/lib/enter-key";
import { useConsequence } from "@/components/ConsequenceDialog"; import WizardPrefill from "./WizardPrefill"; import WizardMore, { 露出格 } from "./WizardMore"; import { 传名片原图, 清名片待传, 名片代 } from "./wizard-card";
const 草稿键 = "项目建档向导";
const 时间格式 = "YYYY-MM-DD HH:mm";
/** 第一行号码类型 → 多加一行默认的 kind（跟第一行同类） */
const 第一行的kind = (t?: string) => 内置号码种类.find((x) => x.验 && x.验 === t)?.kind;
export type { 稿 };
/** 企业版新建线索（10-26）：负责人、渠道必选；只留联系方式、首次沟通记录、跟进节点、下一步这几格预设 */
/** 分配方式们：这个人能用、还启用着的分配方式（10-27 A7：五种都生效，只有「指定分配」要选负责人） */
/** 默认分配方式：按业务角色（11-01 会议 §1 / §3：市场 → 自动分配，销售 → 个人自持，其他 → 暂不分配）；是销售：选自动分配要再确认（A9） */
export type 企业建档 = { 常用?: 常用项; 渠道们: 可选渠道[]; 节点们: readonly string[]; 分配方式们: { i: number; 名: string }[]; 默认分配方式?: number | null; 是销售?: boolean; 没角色?: boolean;
  /** 市场成员（按岗位：市场管理、渠道运营）：选自动分配时业务线换成「分配方向」，默认按客户区域 → 电话 → 本人事业部（P-转-26，11-18） */
  按区域?: boolean;
  /** 本人事业部（分配方向的第三步默认，after-create-assign 新建分配方式数据） */
  本人线?: 线 | null;
  /** 销售录线索时业务线默认带本人那条（多条线的认不出 = null，仍留空必填） */
  销售线?: 线 | null;
  /** 企业版普通销售（10-27 会议）：新建客户负责人只能是自己，没开项目时「客户负责人」不摆（wizard-data.ts） */
  客户只给自己?: boolean;
  /** 市场成员（市场管理、渠运、按部门 / 逐人认的，X-93）：没开项目时摆「项目分配方式」（11-18，new-cust-assign.ts） */
  是市场?: boolean;
  /** 市场判定（E-951）：开关开着 + 我是市场成员才 true，分配方式那一格多摆「终止」；别的人 / 开关关着没有这格，界面和原来一样（after-create-assign 新建分配方式数据） */
  市场判定?: boolean;
  /** 指定分配的负责人下拉只列这些人（审核 11-18 追加，after-create-assign 新建分配方式数据 → assign-eta 可指定的人）；没给 = 不筛 */
  可指定?: string[];
  /** 除了被管理员暂停其余都合格的人：下拉里只许灰着露这些（T-0384 审后改） */
  暂停可指定?: string[];
  /** 市场成员指定分配按方向筛（P-转-26，11-20）：业务线选了内贸 / 外贸，负责人下拉再只留这个方向能挑的人；没给 = 不按方向筛 */
  指定候选表?: 指定候选表 | null; 暂停候选表?: 指定候选表 | null;
  /** 新建项目的回收日预估（wizard-data.ts 回收预估）：起点日 + 各进程天数（内贸 / 外贸）；超时回收关着 = null */
  回收预估?: { 起点日: string; 内贸: Record<string, number>; 外贸: Record<string, number> } | null } | null;
/** 向导要的服务端数据（wizard-data.ts 建档向导数据）：页面和弹窗共用 */
export type 建档数据 = { users: 可选成员[]; 要下一步: boolean; 企业: 企业建档 };
/** 弹窗里摆向导（U-新建-01，10-31 会议）：不摆页头，「存草稿离开」改成关弹窗，建好了先关再跳 */
type 弹窗模式 = { 关: () => void } | null;
/**
 * 客户页「新增项目」（原型 cr.old，11-15 起和「新增项目」同一张表）：客户已经定了是这一位——客户段收成一行、不能换，
 * 项目名默认带客户名，负责人默认客户负责人（在候选里才带），首条沟通挂哪位联系人可选；建好落回这位客户页、停在新项目
 */
export type 预选客户 = {
  联系人们?: { id: string; name: string; isPrimary: boolean }[]; 项目名?: string; 默认负责人?: string | null;
};

/** 项目开关（P-界面-36）：客户页「新建客户」默认关；「新增项目」默认开；新线索、团队版「新建项目」开着并锁住（原整页 11-15 删了，现在都是弹窗） */
export type 项目开关 = "关" | "开" | "锁开";

const 几天后 = 几天后默认钟点;

/** 销售选自动分配的后果（A9）：就地黄条一句，原型 cr.revised 去掉「也收不回来」 */
const 销售自动分后果 = "分出去后你将看不到这个项目";

/** 企业版：这次选了「指定时间」分配（PR3）的那个值；现在分配 / 分配方式不是指定、自动 = null */
const 定时值 = (d: 稿, 企业: 企业建档): string | null =>
  企业 && (d.项目.分配方式 === 0 || d.项目.分配方式 === 1) && typeof d.项目.定时分配 === "string" ? d.项目.定时分配 : null;
/** 市场成员选了自动分配（P-转-26，用户 11-17）：业务线不用选、不交，服务端按客户区域定内贸 / 外贸 */
const 区域定线中 = (d: 稿, 带项目: boolean, 企业: 企业建档) => 带项目 && !!企业?.按区域 && d.项目.分配方式 === 1;

/** 企业版：这次要不要选负责人。只有「指定分配」要；没有可选的分配方式（老配置）照旧选负责人 */
const 要选负责人 = (d: 稿, 企业: 企业建档) => !!企业 && (!企业.分配方式们.length || d.项目.分配方式 === 0);
/**
 * 没开项目（只建客户）时给市场成员摆的「项目分配方式」能选哪几种（11-18）：指定 / 自动 / 暂不分配 ∩ 他能用的；
 * 不是市场成员、一样都用不了 = 空（不摆这一格，照原来客户负责人默认自己、可改）
 */
const 只建分配们 = (企业: 企业建档) => (企业?.是市场 ? 新客户分配方式们(企业.分配方式们) : []);
/** 这次只建客户交不交项目分配方式：没开项目、摆了这一格 */
const 摆只建分配 = (带项目: boolean, 企业: 企业建档) => !带项目 && 只建分配们(企业).length > 0;
/** 没开项目时「客户负责人」这一格摆不摆：摆了项目分配方式的只在指定分配时选；普通销售只能是自己，不摆 */
const 摆客户负责人 = (d: 稿, 带项目: boolean, 企业: 企业建档) => (摆只建分配(带项目, 企业) ? d.只建分配?.方式 === 0 : !带项目 && !企业?.客户只给自己);
export function 空稿(ownerId: string, currency: string, 首类型: string): 稿 {
  return {
    phone: "",
    联系人: { name: "", position: "", phone: "", email: "", wechat: "" },
    客户: { name: "", school: "", remark: "" },
    项目: { name: "", ownerId, amount: null, currency, remark: "" },
    跟进: { type: 首类型, content: "", occurredAt: dayjs().format(时间格式) },
  };
}

/** 企业版查重认的是「类型 + 号码」：换了类型要重查 */
const 查过键 = (d: 稿, 企: boolean) => (企 ? `${d.号码类型 ?? ""}|${d.phone.trim()}` : d.phone.trim());

/** 一张表上的格子（P-界面-36）：校验出错时按它就地标红、滚过去 */
type 格 = "号码类型" | "号码" | "更多号码" | "联系人" | "客户名" | "来源" | "业务线" | "项目分配" | "市场判定" | "项目名" | "分配方式" | "负责人" | "客户负责人" | "分配时间" | "内容" | "节点" | "下一步时间" | "下一步计划";
/** 服务端拒绝的原因对到哪一格（按原因里的字找，越具体越靠前） */
const 向导字段对照: 字段对照 = [
  [/对个人的称呼|看着像人名|^客户名称和联系人/, ["客户名"]],
  [/号码|电话|手机|座机/, ["号码"]],
  [/业务线/, ["业务线"]],
  [/项目名称|项目名/, ["项目名"]],
  [/渠道|触点|来源/, ["来源"]],
  [/联系人姓名/, ["联系人"]],
  [/客户名称|客户全称|名称/, ["客户名"]],
];
type 差项 = { 格: 格; 话: string };

/**
 * 整张表还差什么（一个弹窗填完，P-界面-36）；空 = 能建。按钮不变灰，点了才把这些就地标红（原型 cr.validate）。
 * 没开项目：只看客户和首条沟通；企业版客户业务线必填（M-必填-13），开了项目跟项目的业务线走
 */
export function 还差们(d: 稿, 带项目: boolean, 要下一步: boolean, 企业: 企业建档 = null, 老 = false, 号待查 = false, 不判 = false, 我id?: string): 差项[] {
  const 差: 差项[] = [];
  const 记 = (格: 格, 话: string) => void 差.push({ 格, 话 });
  let 判差话: string | null = null, 判差落下一步 = false;
  // 挑了老客户：客户那几格不用填，只看项目和首条沟通
  if (!老) 客户还差(d, 企业, 记, 号待查);
  if (企业 && !d.项目.业务线 && !区域定线中(d, 带项目, 企业)) 记("业务线", 带项目 ? 业务线必填 : 客户业务线必填);
  if (!老 && 摆只建分配(带项目, 企业) && d.只建分配?.方式 === undefined) 记("项目分配", "请选项目分配方式");
  // 空串 = 改业务线时清掉的（T-0605，没动过的是 undefined / 自己）：要重新选，不悄悄记回自己名下
  if (!老 && 摆客户负责人(d, 带项目, 企业) && d.客户负责人 === "") 记("客户负责人", "请重新选客户负责人");
  // 市场判定（E-951，Even 12-18）：只看去向，指定给自己按暂不分配核下一步（同服务端）；仅记录用的不判
  if (企业?.市场判定 && !不判 && (带项目 || 摆只建分配(带项目, 企业))) {
    const 方式 = 带项目 ? d.项目.分配方式 : d.只建分配?.方式;
    const 自指 = 方式 === 0 && !!我id && (带项目 ? d.项目.ownerId : d.客户负责人) === 我id && 企业.分配方式们.some((x) => x.i === 3), 折 = 自指 ? 3 : 方式;
    判差话 = 判定还差(d.市场判定, { 分配方式: 折, 下一步已填: !!d.跟进.下一步?.trim(), 指定给自己: 自指 });
    判差落下一步 = d.市场判定?.去向 !== "终止" && 折 === 3;
  }
  项目沟通还差(d, 带项目, 要下一步 && !(!!企业?.市场判定 && !不判 && (带项目 || 摆只建分配(带项目, 企业)) && d.市场判定?.去向 === "终止"), 企业, 记); // T-0551 终止免下一步（同服务端）
  if (判差话) { // 终止才有「市场判定」格；暂不分配 / 指定给自己没写下一步记到「下一步计划」格；没选分配方式不另记
    if (d.市场判定?.去向 === "终止") 记("市场判定", 判差话);
    else if (判差落下一步) { const 已有 = 差.find((x) => x.格 === "下一步计划"); if (已有) 已有.话 = 判差话; else 记("下一步计划", 判差话); }
  }
  return 差;
}

/**
 * 号待查 = 号码填了、这个号还没查过（失焦那一下的查重还在路上，或还没离开输入框）：查过是首次录入就会照 带进联系人 把号码带进联系人那几格，
 * 缺项按带进去之后的联系人算——不然填完号码直接点「保存」，联系人那条按旧的空格子报缺、焦点落到联系人姓名（3703 补点 ad2883cd）。
 * 查过了（撞了 / 格式不对就没带）按联系人那几格的现状算
 */
function 客户还差(d: 稿, 企业: 企业建档, 记: (格: 格, 话: string) => void, 号待查 = false) {
  const 企 = !!企业;
  if (企 && !d.号码类型) 记("号码类型", "请选择号码类型");
  if (!d.phone.trim()) 记("号码", 企 ? "请填号码" : "请填电话");
  // 多加的号码：填了号没选类型的就地说是第几个（空行不管，交的时候丢掉）
  const 没类型 = 企 ? (d.更多号码 ?? []).findIndex((x) => x.value.trim() && !x.kind) : -1;
  if (没类型 >= 0) 记("更多号码", `第 ${没类型 + 2} 个号码请选择号码类型`);
  // 企业版：「未知」「待定」「暂未确认」这类占位不算填了（11-03 A2-2，服务端同一句）
  // 企业版新建客户名称必填（E-1033，服务端 saveCustomer 同一条）；填了占位词照拦
  if (!hasVisibleText(d.客户.name)) 记("客户名", 企 ? 新建客户名必填话 : "请填写名称");
  else if (企 && 是占位值(d.客户.name)) 记("客户名", `${占位名提示("客户名称")}；不知道就点「暂时不知道」`);
  // 联系人姓名：企业版选填（11-17「联系人姓名不一定知道」），和联系方式至少一项（联系人电话 / 第一行带进的号 / 多加的号码，同服务端 联系人姓名问题）
  const 人 = 企 && 号待查 && d.phone.trim() ? { ...d.联系人, ...带进联系人(d.联系人, d.带过, d.号码类型 ?? "", d.phone.trim()).改 } : d.联系人;
  const 姓名问题 = 联系人姓名问题(企, 人.name, [人.phone, 人.email, 人.wechat, ...(企 ? (d.更多号码 ?? []).map((x) => x.value) : [])]);
  if (姓名问题) 记("联系人", 姓名问题);
  else if (企 && 是占位值(d.联系人.name)) 记("联系人", 占位名提示("联系人姓名"));
  const 来源 = 企业 ? 新建来源还差(d.客户.渠道, d.客户.触点) : "";
  if (来源) 记("来源", 来源);
}

function 项目沟通还差(d: 稿, 带项目: boolean, 要下一步: boolean, 企业: 企业建档, 记: (格: 格, 话: string) => void) {
  const 企 = !!企业;
  if (带项目) {
    if (!d.项目.name.trim()) 记("项目名", "请填写项目名称");
    else if (企 && 是占位值(d.项目.name)) 记("项目名", 占位名提示("项目名称"));
    else if (d.项目.name.trim().length > 项目名上限) 记("项目名", `项目名称请控制在 ${项目名上限} 字以内`);
    if (企业 && 企业.分配方式们.length && d.项目.分配方式 === undefined) 记("分配方式", "请选分配方式");
    if (要选负责人(d, 企业) && !d.项目.ownerId) 记("负责人", "请选项目负责人");
    const 定时 = 定时值(d, 企业);
    if (定时 !== null) {
      const 认 = 认定时分配(定时);
      if (!认.ok) 记("分配时间", 认.error);
    }
  }
  if (!d.跟进.content.trim()) 记("内容", "请填写这次沟通的内容");
  if (带项目 && 企业) {
    if (!d.跟进.节点 || !企业.节点们.includes(d.跟进.节点)) 记("节点", "请选当前进程（线索阶段的哪一步）");
    else if (企业.节点们.indexOf(d.跟进.节点) > 企业.节点们.indexOf(有效线索节点)) 记("节点", 建档不能过线索验证);
  }
  // 超时回收是项目的钟：没开项目不要求下一步（填了记成客户上的跟进计划）
  if (带项目 && 要下一步 && !d.跟进.下一步时间) 记("下一步时间", "请填下一步时间");
  if (带项目 && 要下一步 && 企业 && !d.跟进.下一步?.trim()) 记("下一步计划", "请写下一步计划");
}

/**
 * 新建弹窗（P-界面-36，11-15 用户：「之前是填入手机号客户名……不用分5步」）：客户、项目、首条沟通一个表单分三段。
 * 项目是开关：有项目就打开、下面填项目信息，没项目只建客户（首条沟通算客户沟通）；新线索进来开着并锁住。
 * 号码、客户名离开输入框自动查重，也可手动点；中途关掉不落库，填过的每格存本机草稿（一人一份），下次接着填；建好一笔落库，失败整笔不留
 */
/** 交给 saveCustomer 的 企业资料：业务线（只建客户才交，undefined = 不交）+ 客户地址三格（填了才交）；都没有 = 不带这一格 */
function 向导企业资料(业务线: string | null | undefined, 地址: 向导客户地址 | null): { 企业资料?: { bizLine?: string | null } & Partial<向导客户地址> } {
  const 资料 = { ...(业务线 !== undefined ? { bizLine: 业务线 } : {}), ...(地址 ?? {}) };
  return Object.keys(资料).length ? { 企业资料: 资料 } : {};
}

export default function ProjectWizard({ users, 要下一步, 企业 = null, 新线索 = false, 弹窗 = null, 开关 = "锁开", 老客户起手 = null, 预选 = null }: { users: 可选成员[]; 要下一步: boolean; 企业?: 企业建档; 新线索?: boolean; 弹窗?: 弹窗模式; 开关?: 项目开关; /** 「新增项目」选老客户、在选框里已经挑好的那一位（原型 pr.old）：客户段一打开就收成这一位 */ 老客户起手?: 可挑客户 | null; /** 客户页「新增项目」：老客户起手 那一位定死（原型 cr.old） */ 预选?: 预选客户 | null }) {
  // 草稿在本机 localStorage 里，服务端渲染时读不到；挂上之后再按草稿起头，免得两边对不上
  const 挂上了 = useSyncExternalStore(不订阅, () => true, () => false);
  const 我 = useMe();
  // 挑好老客户进来的：草稿按这位客户各存一份，别把新客户那份没填完的项目、沟通带到这位客户上
  const 全名 = 草稿全名(我?.id, 老客户起手 ? `${草稿键}:${老客户起手.id}` : 草稿键);
  if (!挂上了) return null;
  const 旧 = 读草稿(全名) as { 稿?: 稿 } | null;
  return <WizardBody key={全名} users={users} 要下一步={要下一步} 企业={企业} 新线索={新线索} 弹窗={弹窗} 开关={开关} 全名={全名} 旧={旧?.稿 && 有内容(旧.稿) ? 旧.稿 : null} 老起手={老客户起手} 预选={老客户起手 ? 预选 : null} />;
}

const 不订阅 = () => () => {};

/** 介绍人客户下拉（P-渠道-09）：选了「客户介绍」才挂上，挂上才取客户名单（和客户表单同一个 推荐人候选） */
function ReferrerPicker({ value, 叫法, onChange }: { value?: string; 叫法: string; onChange: (v: string | undefined) => void }) {
  const [候选, set候选] = useState<{ id: string; name: string }[] | null>(null);
  const [出错, set出错] = useState(false);
  useEffect(() => {
    let 作废 = false;
    推荐人候选().then((r) => { if (!作废) set候选(r); }, () => { if (!作废) set出错(true); });
    return () => { 作废 = true; };
  }, []);
  return (
    <Select
      aria-label={`介绍人${叫法}`}
      className="cr-full"
      showSearch
      allowClear
      placeholder={`选择介绍他来的已有${叫法}（可不选）`}
      optionFilterProp="label"
      value={value || undefined}
      loading={候选 === null && !出错}
      notFoundContent={出错 ? `${叫法}名单没取到，关掉这格重选一次触点再试` : 候选 === null ? "正在取…" : undefined}
      options={(候选 ?? []).map((c) => ({ value: c.id, label: c.name }))}
      onChange={(v?: string) => onChange(v || undefined)}
    />
  );
}

/**
 * 「新增客户」「新增项目」弹窗（U-新建-01、P-界面-36）：三个入口同一个表单、同一套查重（含联系人查重），按入口定标题和项目开关。
 * 草稿照旧每改一格存本机，关掉不弹提示（角落那行「已存草稿」看得见），下次点开接着填
 */
/** afterClose：关的动画走完以后（框接框的那条路用它把焦点放回「新建」，projects/NewProjectFlow.tsx）。项目：不给 = 开（新增项目那条路） */
export function 建档弹窗(props: { open: boolean; 标题: string; 数据: 建档数据; onClose: () => void; afterClose?: () => void; 项目?: 项目开关; 老客户?: 可挑客户 | null; 预选?: 预选客户 | null; 焦?: { 类: string; 可还: boolean } }) {
  return <WizardModal {...props} />;
}

// 要用 hook（当前用户），组件名得是大写英文开头（react-hooks 规则）
function WizardModal({ open, 标题, 数据, onClose, afterClose, 项目 = "开", 老客户 = null, 预选 = null, 焦 }: { open: boolean; 标题: string; 数据: 建档数据; onClose: () => void; afterClose?: () => void; 项目?: 项目开关; 老客户?: 可挑客户 | null; 预选?: 预选客户 | null; 焦?: { 类: string; 可还: boolean } }) {
  return (
    <Modal open={open} title={标题} footer={null} width={760} onCancel={onClose} afterClose={afterClose} destroyOnHidden mask={{ closable: false }} rootClassName={焦?.类} focusable={{ focusTriggerAfterClose: 焦?.可还 ?? true }}>
      <ProjectWizard users={数据.users} 要下一步={数据.要下一步} 企业={数据.企业} 弹窗={{ 关: onClose }} 开关={项目} 老客户起手={老客户} 预选={预选} />
    </Modal>
  );
}

/** 下拉撑满格子（FollowMethodSelect 只收 style） */
const 满宽 = { width: "100%" };

/** 建好后按钮上的 ✓ 停一下再走（原型 cr.submit：原地转圈 → ✓ → 落到新客户页） */
const 落定停留 = 600;
/** 建完有一句结果（已分给谁）时多停一会儿，读得完再关框 */
const 读一句停留 = 1600;

/**
 * 要下一步 = 企业版开了超时回收：带项目时首条沟通要填下一步时间（项目建在线索阶段）。
 * 能填下一步 = 企业版：没开超时回收也摆这一格、选填，默认 3 天后（P-界面-34）
 * 企业版 = 先选号码类型、按类型验格式、全公司查重（2026-10-26，customers/number-actions.ts）
 */
function WizardBody({ users, 要下一步, 企业, 新线索, 弹窗, 开关, 全名, 旧, 老起手 = null, 预选 = null }: { users: 可选成员[]; 要下一步: boolean; 企业: 企业建档; 新线索: boolean; 弹窗: 弹窗模式; 开关: 项目开关; 全名: string; 旧: 稿 | null; 老起手?: 可挑客户 | null; 预选?: 预选客户 | null }) {
  const 企业版 = !!企业;
  const 能填下一步 = 企业版 || 要下一步;
  const router = useRouter();
  /** 建完落到新客户 / 新项目：等新页时顶上的条亮（lib/nav-pending.ts，跳转优化 PR-A）。
      用壳里那份：弹窗先关、向导卸了，等待条照样挂到新页提交（审查补） */
  const 去页 = useShellNavGo();
  const b = useBusiness();
  const 我 = useMe();
  const 能选类型 = 跟进类型们(外贸精简(b)).filter((t) => t.value !== "TASK" && t.value !== "REMIND");
  // 不在候选里的「我」（老板、管理员不做销售）默认还是记在我名下（服务端也这么填）：下拉里补上我自己，不然那一格露出内部编号
  const 负责人选项 = 我 && !users.some((u) => u.id === 我.id) ? [...成员选项(users), { value: 我.id, label: 我.name }] : 成员选项(users);
  // 负责人默认当前登录的人（P-界面-33，可改）；跟进节点默认线索第一步；号码类型默认手机号（最常见）；下一步时间默认 3 天后（P-界面-34）
  const 新稿 = (): 稿 => {
    const n = 空稿(企业 ? 我?.id ?? "" : 默认负责人(我, users) ?? 我?.id ?? "", b.currency || 默认币种, 能选类型[0]?.value ?? "PHONE");
    const 跟进 = 能填下一步 ? { ...n.跟进, 下一步时间: 几天后(3) } : n.跟进;
    // 分配方式按业务角色给默认值（服务端算好，能用的才给）；没给的、只有一种能用就直接选上
    const 默认 = 企业?.默认分配方式;
    const 分 = 默认 !== undefined && 默认 !== null && 企业?.分配方式们.some((x) => x.i === 默认) ? 默认 : 企业?.分配方式们.length === 1 ? 企业.分配方式们[0].i : undefined;
    // 挑好老客户进来的（cr.old / pr.old）：项目名默认带客户名（客户页给的简称优先，能改）；客户页给了默认负责人、又在候选里，就带上
    const 起名 = 老起手 ? (预选?.项目名 || 老起手.name).slice(0, 项目名上限) : "";
    const 起负责 = 预选?.默认负责人 && users.some((u) => u.id === 预选.默认负责人) ? 预选.默认负责人 : null;
    const 项目 = { ...n.项目, ...(企业?.销售线 ? { 业务线: 企业.销售线 } : {}), ...(起名 ? { name: 起名 } : {}), ...(起负责 ? { ownerId: 起负责 } : {}) };
    // 没开项目时的项目分配方式（市场成员，11-18）：默认自动分配，用不了退回暂不分配（原来建给自己记的）
    const 只建 = 只建分配们(企业);
    const 只建默认 = 只建.length ? 新客户默认分配方式(只建.map((x) => x.i)) : undefined;
    return 企业
      ? { ...n, 号码类型: "手机号", 客户负责人: 我?.id, 项目: { ...项目, 分配方式: 分 }, 跟进: { ...跟进, 节点: 企业.节点们[0] }, ...(只建默认 !== undefined ? { 只建分配: { 方式: 只建默认 } } : {}) }
      : { ...n, 客户负责人: 我?.id, 项目, 跟进 };
  };

  const 锁 = 开关 === "锁开";
  const [带项目, set带项目] = useState(开关 !== "关");
  const 判定 = useFollowJudge();
  // 上次没填完的接着填
  const [原稿, 置稿] = useState<稿>(() => {
    if (!旧) return 新稿();
    const 合 = { ...新稿(), ...旧 };
    // F-063：上线前老草稿里手选的分配方向（旧「分配方向」格）= 业务线手选，界面上显示的就是将来按它分的那条线
    const 旧方向 = 旧.只建分配?.方向;
    return 还原老带(旧方向 && !旧.项目?.业务线手选 ? { ...合, 项目: { ...合.项目, 业务线: 旧方向, 业务线手选: true } } : 合);
  }), [setD] = useState(() => 跟名写稿(置稿, 企业版));
  // F-063（12-03）：只建客户页业务线和分配方向合成一格。按区域的市场成员没手选业务线时，业务线 = 按 客户地址 → 电话 → 本人事业部 算的预填（一路跟着填的号变）；
  // 手选了就以选的为准。算出来的值不进草稿 state（不用 effect 回写），d 是带预填的稿
  const 只建预填中 = !原稿.项目.业务线手选 && 摆只建分配(带项目, 企业) && !!企业?.按区域;
  const 只建方向默认 = 默认分配方向({
    客户: 向导客户地址值(原稿.客户.地址),
    号们: 取当前号们(原稿),
    本人线: 企业?.本人线 ?? null,
  });
  const d: 稿 = 只建预填中 ? { ...原稿, 项目: { ...原稿.项目, 业务线: 只建方向默认.线 } } : 原稿;
  // 首条沟通的方式按个人习惯默认（11-18，同记沟通框）：带回了草稿的以草稿为准，人改过的不盖；填默认不算打字，不存草稿
  const 人改了方式 = useHabitDefault(!旧, (x) => setD((o) => ({ ...o, 跟进: { ...o.跟进, type: x.type, method: x.method } })));
  const [已查, set已查] = useState<string | null>(null);
  const [撞, set撞] = useState<DuplicateHit>(null);
  // 企业版「查重」回来的那句（格式不对 / 首次录入 / 撞了哪种）
  const [企查, set企查] = useState<查号码结果 | null>(null);
  const [放行们, set放行们] = useState<string[]>([]);
  const 记放行 = (id: string) => set放行们((x) => (x.includes(id) ? x : [...x, id]));
  // 恢复键点下去时别人已先恢复了：服务端那句挂在对应的查重结果上，换了结果就不再显示
  const [恢复话, set恢复话] = useState<{ 查: 查号码结果; 话: string } | null>(null);
  // 查重领取成了（F-016）那一句：有它时撞号面板只剩它（不重查、不摆挂靠 / 协同），下次查号、改号码清掉
  const [领成话, set领成话] = useState("");
  const [查中, set查中] = useState(false);
  // 企业版客户名查重（P-挂靠-01）：离开客户名那格就查；撞了就地摆出负责人和申请挂靠，改了名字再查
  const [名查, set名查] = useState<{ 名: string; 号键: string; 撞: 名撞结论 | null; 提示: string } | null>(null);
  const [名查中, set名查中] = useState(false);
  // 老客户新增项目（原型 cr.old）：弹窗里客户名直接搜到老客户，挑中后客户段收成一行，下面接着填项目和沟通（企业版，走 给客户建项目）
  const 能挑老客户 = 企业版 && !!弹窗;
  const [老客户, set老客户] = useState<可挑客户 | null>(能挑老客户 ? 老起手 : null);
  const [候选, set候选] = useState<可挑客户[]>([]);
  // T-1214：查号查出是自己名下的客户 → 自动进老客户模式（记着是哪位）；「只记到现有项目」= 改走写进现有项目那一条，不新开项目
  const [号认老, set号认老] = useState<string | null>(null);
  const [只记现有, set只记现有] = useState(false), [记到选, set记到选] = useState<string>();
  /** 客户页「新增项目」：客户定死（不摆「换」）；首条沟通挂哪位联系人（默认主要联系人） */
  const 锁客户 = !!预选 && !!老客户 && 老客户.id === 老起手?.id;
  /** 市场判定（E-951）：开关开着的市场成员、带项目或摆了项目分配方式（只建客户）时，分配方式那一格才多摆「终止」（不再摆合不合格）。别的人 / 开关关着 = false，界面不变 */
  const 市场判定要交 = !!企业?.市场判定 && (带项目 || 摆只建分配(带项目, 企业));
  /** 下一步（时间 + 计划）必填：开了超时回收要填 */
  const 下一步必填 = 要下一步 && !(市场判定要交 && d.市场判定?.去向 === "终止");
  const 联系人们 = 锁客户 ? 预选?.联系人们 ?? [] : [];
  const [联系人Id, set联系人Id] = useState<string | undefined>(() => (联系人们.find((c) => c.isPrimary) ?? (联系人们.length === 1 ? 联系人们[0] : undefined))?.id); // 几位又没设主要的不替人猜（T-0727）
  const 问 = useContactAsk({ customerId: 老客户?.id });
  // P-转-07：这次走 X-18、客户名下有同事的项目，会一起转走的先列出来（同分配弹窗、原客户页「新增项目」）
  const 问一起转 = useCarryConfirm();
  const [问后果, 后果框] = useConsequence();
  const [交中, set交中] = useState(false);
  // 领取在办：号码格和查重先别动（办完或没办成再放开）
  const [领中, set领中] = useState(false);
  const [建好了, set建好了] = useState(false);
  // 设计语言 E1（D14）：提交键统一叫「保存」（建好 → 保存、建好并分出去 → 保存并分出去、已建好 → 已保存）
  // 原型 cr.submit / g.save：建好了在「建好」按钮里打勾，不弹顶部提示；没建成 / 没查成的原因就地写（role=alert）：；查重的写在客户那节头下面，建档的写在底栏上面。下一次点的时候清掉
  const [查错, set查错] = useState("");
  const [交错, set交错] = useState("");
  // 服务端回错（跨线被拦、查重、超上限…）出现时滚到看得见：手机上它在弹窗最底下，落在可视区外，用户点保存后看不到任何反应（1213A fix70b R2）。
  // nearest：已经看得见就不动（桌面不跳）；role=alert 在元素上，读屏自己会读
  const 交错条 = useScrollErr(交错);
  // 服务端拒绝对得上哪一格：红字写在那格下面（同点保存缺项的红字）、滚过去聚焦，不再只写在底栏上面；对不上的仍写底栏上面一行（1215A-25）。改任何一格就收
  const [格拒, set格拒] = useState<{ 格: 格; 话: string } | null>(null);
  // 保存时按邮箱 / 微信 / 阿里 ID 撞上同事客户（外贸模板）：错误下面摆同一个「申请挂靠」（F-060）
  const [转审批号, set转审批号] = useState(""); // 转了二次新建审批的那个号（查过键）
  const [交错挂靠, set交错挂靠] = useState<撞号露出 | null>(null);
  /**
   * 建完的那句结果（自动分给谁 / 没分出去为什么 / 同号已写进现有项目），不弹顶部提示：写在底栏上面（role=status）。
   * 分出去了（转走）停一会儿再关框；没分出去、同号协同要人读完：「建好」换成「知道了」，点了才关框、跳页
   */
  // 撞号确认卡点「是」时带上这次录入的渠道、联系人、原文（首条沟通 / 客户备注），服务端推给负责人
  const 取录入材料 = () => ({ 渠道: d.项目.渠道 || d.客户.渠道 || null, 联系人: d.联系人.name, 备注: [d.项目.remark?.trim() && "项目备注", d.客户.remark?.trim() && `${b.customer}备注`].filter(Boolean) as string[], 原文: [d.跟进.content, d.项目.remark, d.客户.remark].map((x) => (x ?? "").trim()).filter(Boolean).join("\n") });
  const [建后话, set建后话] = useState<{ 话: string; 警: boolean } | null>(null);
  const [知道了, set知道了] = useState<(() => void) | null>(null);
  /** 「知道了」那颗键上的字：客户转走、我看不到这位客户了写「返回」（回来处那张列表） */
  const [知道了字, set知道了字] = useState("知道了");
  /** 有结果那句：转走的停 1.6 秒（读得完一句）再走；要读原因的等人点「知道了」 */
  const 读完再走 = async (提示: string | null | undefined, 转走: boolean, 走: () => void, 等点?: string) => {
    if (!提示) {
      await new Promise((ok) => setTimeout(ok, 落定停留));
      return 走();
    }
    // 带「请在 X 前记录…」限时那句的是正常的完成提示（E-577），不用警告色
    set建后话({ 话: 提示, 警: !转走 && !只是限时句(提示) });
    // 等点：这一句后果重（我看不到这位客户了），读完点了才走，不按时间自己走
    if (等点) set知道了字(等点);
    if (!转走 || 等点) return void set知道了(() => 走);
    await new Promise((ok) => setTimeout(ok, 读一句停留));
    走();
  };
  /**
   * 建好之后凭票传首条沟通的附件：全传上回 null，有没传上的回一句（建好照旧，读完点「知道了」再走）。
   * 转走了（指定给别人 / 自动分配 / 进公海）：录入人已不是负责人、补不了（时间线不让传、项目页要负责人或记的人），叫他找负责人；
   * 前一句提示里写着分给了谁。还在我名下的照旧「到这条沟通上补传」
   */
  const 传首条附件 = async (r: object): Promise<string | null> => {
    if (!附件们.length) return null;
    const 票 = "附件票" in r ? (r as { 附件票?: { followUpId: string; 票: string } }).附件票 : undefined;
    const 找谁 = "转走" in r && r.转走 ? "请让负责人在这条沟通上补传" : "到这条沟通上补传";
    if (!票) return `建好了，截图 / 附件没传上：没拿到上传凭据，${找谁}`;
    set建后话({ 话: `建好了，正在传 ${附件们.length} 个截图 / 附件…`, 警: false });
    const 错 = await 传沟通附件(票.followUpId, 附件们, 票.票);
    if (!错.length) return null;
    return 错.length === 附件们.length
      ? `建好了，截图 / 附件没传上（${错[0]}），${找谁}`
      : `建好了，${附件们.length} 个截图 / 附件传上 ${附件们.length - 错.length} 个，${错.length} 个没传上（${错[0]}），${找谁}`;
  };
  const [显错, set显错] = useState(false); const 手机 = Grid.useBreakpoint().md === false; // 手机底栏常写「还差 N 项」（T-1457）
  /**
   * 首条沟通的截图 / 附件（11-18，选填）：和记沟通框同一个挑选块，先挑好；建档交 要传附件，建好凭回来的票逐个传，挂在这条首条沟通上（lib/enterprise/first-follow-ticket.ts：建好就分走了也传得上）。文件进不了本机草稿，关掉弹窗就没了（同记沟通框）
   */
  const [附件们, set附件们] = useState<File[]>([]);
  const [已存, set已存] = useState(!!旧);
  const [接着填, set接着填] = useState(!!旧);

  // 发版静默换版：没提交的向导登记着（改 里登记），建好 / 丢掉 / 离开时撤（lib/swap-guard.ts）
  useEffect(() => () => 撤未提交(全名), [全名]);

  /** 清掉草稿并撤掉「未提交」登记（两句一起做，别分开漏一句） */
  const 丢稿 = (建成?: boolean) => {
    把.作废(建成); 清草稿(全名);
    撤未提交(全名);
  };

  // 最新的稿（查号等了服务端回来后要按它拼，不能用发起时的旧稿）
  const [办完, set办完] = useState(false);
  const { dRef, 带回附件, 把, 读稿 } = useWizardDraftRef(d, 全名, 附件们.length, 办完);
  const [起稿] = useState(新稿);

  const 改 = <K extends keyof 稿>(k: K, v: Partial<稿[K]> | 稿[K]) => {
    set办完(false); const 存 = 把.存稿口();
    setD((o) => {
      const n = 跟全(o, { ...o, [k]: typeof v === "object" && v !== null ? { ...(o[k] as object), ...v } : v } as 稿, 企业版);
      if (存(n)) 登记未提交(全名);
      return n;
    });
    set已存(true);
    set格拒(null);
    // 改了任何一格，上一次被拒的那句当场收（底栏上面那行同样；撞号的「申请挂靠」条一起）
    set交错(""); set交错挂靠(null);
  };

  /** 不经 改 的改稿（改 会清掉刚写的提示）：改完存草稿 */
  const 静改 = (变: (o: 稿) => 稿, 存 = 把.存稿口()) => setD((o) => { const n = 跟全(o, 变(o), 企业版); 存(n); return n; });
  const 换 = useMove换公司(查过键(d, 企业版), (变) => 静改((o) => ({ ...o, 联系人: 变(o.联系人) }))); // T-1335
  const 取号 = () => { const 号 = dRef.current.提交号 ?? 新提交号(); 静改((o) => ({ ...o, 提交号: 号 })); return 号; };
  const 查次 = useRef(0);
  const 点着 = useRef(false);
  /** 按下那一刻主键写的字：失焦查名恰好回来会把「新建客户」换成「存为草稿」，松手时不能按新字办（T-1667） */
  const 按下的字 = useRef<string | null>(null);
  const 槽 = useRef<槽句柄>(null);
  /** 查号码：能建 = 返回最新的稿（企业版首次录入会把号码带进联系人那一格）；撞了 / 格式不对 / 没查成 = null */
  const 查号 = async (稿面: 稿 = d): Promise<稿 | null> => {
    const 号 = 稿面.phone.trim();
    if (!号 || (企业版 && !稿面.号码类型)) return null;
    set查中(true);
    set查错("");
    const 次 = ++查次.current;
    try {
      if (企业版) {
        const r = await 不算提交(向导查号码, 稿面.号码类型 ?? "", 号);
        // 等的这阵号码换了、又查了一次：这份旧结果作废
        if (次 !== 查次.current) return null;
        set企查(r);
        set领成话("");
        set已查(查过键(稿面, true));
        const 现稿 = 读稿();
        if (r.ok && r.状态 === "我的通讯录已有" && r.撞?.id && r.撞.name && !r.撞.名下 && 能挑老客户 && !老客户 && !换.交(查过键(稿面, true)).换公司 && !放行们.includes(`本人:${号}`) && 现稿.phone.trim() === 号 && 现稿.号码类型 === 稿面.号码类型) {
          set号认老(r.撞.id);
          记到我名下({ 客户id: r.撞.id, 客户名: r.撞.name });
        }
        if (!(r.ok && r.状态 === "首次录入")) return null;
        // 查号码等了一阵服务端，人可能已改了别的格：按当前稿并进去（见 wizard-merge-phone.ts）
        return 并进当前稿(setD, dRef, (o) => 并入企业查号(o, 号, 稿面.号码类型, r.值), (现) => 现.phone.trim() === 号 && 现.号码类型 === 稿面.号码类型, 把.存稿口());
      }
      const hit = await 不算提交(checkDuplicate, 号);
      set撞(hit);
      set已查(号);
      if (hit) return null;
      // 同上：只补联系人电话，并进当前稿；号码已经改了就丢
      return 并进当前稿(setD, dRef, (o) => 并入联系人电话(o, 号), (现) => 现.phone.trim() === 号, 把.存稿口());
    } catch (出错) {
      set查错(动作出错话(出错, "查重没查成，请稍后再试"));
      return null;
    } finally {
      if (次 === 查次.current) set查中(false);
    }
  };

  /** 企业版客户名查重：没撞 = true；不是企业版不查 */
  const 查名 = async (名 = d.客户.name.trim()): Promise<boolean> => {
    if (!企业版) return true;
    // 名字放行要核本次提交的号码（P-挂靠-06）：同 服务端 向导号们（第一行 + 联系人电话 + 更多号码里的手机），名字那步和保存同一结论
    const 当前号们 = 取当前号们(d);
    // 名称选填（11-19）：没填就没有名字可查，算没撞（号码那一半照查）
    if (!名) return true;
    set名查中(true);
    set查错("");
    try {
      const r = await 向导查客户名(名, undefined, 当前号们);
      if (!r.ok) { set查错(r.error); return false; }
      set名查({ 名, 号键: 当前号们.join("|"), 撞: r.撞 ?? null, 提示: r.撞 ? r.提示 : "" });
      return !r.撞;
    } catch (出错) {
      set查错(动作出错话(出错, "查重没查成，请稍后再试"));
      return false;
    } finally {
      set名查中(false);
    }
  };

  const 号查过 = 已查 === 查过键(d, 企业版) && !!d.phone.trim();
  // 撞号确认卡点了「不是」+ 理由、服务端记下（填理由新建）的台账行：这几行不再拦保存，往下走 30 天二次新建（进审批 / 没审批人自动通过，服务端判）
  const 已放行 = (id: string | null | undefined, 已选?: string, 已批准?: boolean) => 已选 === "填理由新建" || !!已批准 || (!!id && 放行们.includes(id));
  const 号放行 = !!换.带人 || !!企查 && 企查.ok && (企查.状态 === "我的通讯录已有" && 放行们.includes(`本人:${d.phone.trim()}`) || (企查.状态 === "重复" || 企查.状态 === "我的通讯录已有") && !!企查.挂靠 && 已放行(企查.挂靠.撞号id, 企查.挂靠.重复咨询已选, 企查.挂靠.二次新建已批准));
  const 号拦 = 号查过 && !号放行 && (企业版 ? !!企查 && !(企查.ok && 企查.状态 === "首次录入") : !!撞);
  const 撞我 = 名查?.撞 && "我名下" in 名查.撞 ? 名查.撞.我名下 : null;
  const 名对上 = !!名查 && 名查.名 === d.客户.name.trim() && 名查.号键 === 取当前号们(d).join("|");
  // T-0704（E-1513）：同名一律不能新建，「不是同一个客户」放行路已关——名字撞上了就拦，没有「放行」这一说（号码撞号的放行 号放行 另算）
  const 名拦 = 企业版 && 名对上 && !!名查?.撞;
  const 差们 = 还差们(d, 带项目, 下一步必填, 企业, !!老客户 || (号查过 && !!企查?.ok && !!企查.销售可领), !号查过, false, 我?.id);
  // 客户名一边打一边搜老客户（停 300ms 再问，晚回来的旧结果丢掉）
  const 搜词 = 能挑老客户 && !老客户 ? d.客户.name.trim() : "";
  useEffect(() => {
    if (!搜词) return;
    let 作废 = false;
    const t = setTimeout(() => { 搜客户(搜词).then((r) => { if (!作废) set候选(r); }, () => {}); }, 300);
    return () => { 作废 = true; clearTimeout(t); };
  }, [搜词]);
  // 业务线默认带这位客户的（A1，和客户页「新增项目」同一个取数）；看不到 / 没开 = null 不带；老客户的区域（P-转-26）：市场成员选自动分配时业务线那格只读显示按区域定的线；客户没填地址 = null，看项目所在地
  // 渠道 = 这位客户的来源渠道：项目渠道默认带它，建时可另选（P-删-03，审核 11-18 P1-1）
  const [老客户区域, set老客户区域] = useState<{ id: string; 资料?: 新项目分配数据["资料"]; 线: 线 | null; 电话线: 线 | null; 渠道: string | null; 后售?: boolean; 只自己?: string } | null>(null);
  const 老id = useRef(老起手?.id ?? null); // 认着 / 挑着哪位：分配数据回来时换人了就丢
  const 带客户业务线 = (c: 可挑客户) => {
    老id.current = c.id;
    新项目分配数据(c.id).then((r) => {
      if (老id.current !== c.id) return;
      const { 项目, 带 } = 认出要带(dRef.current.项目, r, 企业, 我?.id);
      if (带) { 改("项目", 项目); 改("老带", 带); }
      set老客户区域(r ? { id: c.id, 资料: r.资料, 线: r.客户有地址 ? r.客户区域线 : null, 电话线: r.客户电话线 ?? null, 渠道: r.客户渠道 ?? null, ...(r.客户有交付结清 ? { 后售: true } : {}), ...(r.只能自己负责 ? { 只自己: r.只能自己负责 } : {}) } : null);
    }, () => {});
  };
  const 挑中 = (c: 可挑客户) => {
    set老客户(c);
    set带项目(true);
    set名查(null);
    带客户业务线(c);
  };
  const 挑老 = (id: string) => {
    const c = 候选.find((x) => x.id === id);
    if (c) { 静改(撤跟名); 挑中(c); }
  };
  // 名字撞上自己名下的客户（12-15 第三批 E 件）：「记到这位客户上」= 挑中这位老客户，客户段收成一行，项目和首条沟通照填、走 给客户建项目。；项目名没填就带客户名（同挑好老客户进来的 起名，能改）；号码、联系人那几格留在稿里不交，点「换」回来还在
  const 记到我名下 = (c: { 客户id: string; 客户名: string }) => {
    if (跟着客户名(dRef.current) && c.客户名) 改("项目", { name: c.客户名.slice(0, 项目名上限) });
    挑中({ id: c.客户id, name: c.客户名 || d.客户.name.trim(), 附注: null });
  };
  // 认出来的老客户点「换号码」：号码、自动带的项目名一起清，回到新建
  const 退老 = () => { 老id.current = null; 静改(还原老带); };
  const 退认老 = () => { 退老(); set号认老(null); set只记现有(false); set老客户(null); set联系人Id(undefined); set带项目(开关 !== "关");
    if (老客户 && d.项目.name === 老客户.name.slice(0, 项目名上限)) { 改("项目", { name: "" }); if (企业版) 静改(重跟); }
  };
  const 换号码 = () => {
    退认老();
    改("phone", ""); 改("联系人", 带进联系人(d.联系人, d.带过, "", "").改); 静改((o) => ({ ...o, 带过: {} }));
    set企查(null); set已查(null); set领成话("");
  };
  const 另建了 = (id: string) => { // 本人老客户写了理由另建（T-1438）：退出老客户模式，号码和填过的都留着
    记放行(id); 记放行(`本人:${d.phone.trim()}`); set企查((查) => (查 && "挂靠" in 查 && 查.挂靠 ? { ...查, 挂靠: { ...查.挂靠, 重复咨询已选: "填理由新建" } } : 查)); 退认老(); };
  // 销售选自动分配：分出去后就看不到这个项目了（A9）。就地黄条说后果、按钮写明「并分出去」，不再叠一层确认框（原型 cr.auto）
  const 自动分出去 = 带项目 && !!企业?.是销售 && d.项目.分配方式 === 1;
  const 认出的 = 老客户 && 号认老 === 老客户.id ? 老客户 : null;
  // 名下同号不止一位（T-1279）：不替人指到最早那位，一位一行让人选
  const 几位 = 能挑老客户 && !老客户 && 号查过 && 企查?.ok && 企查.状态 === "我的通讯录已有" ? 企查.撞?.名下 : undefined;
  // 手选的老客户不走判定（键照旧「保存」）
  const 态 = 判定表单({
    查: 企查, 查过: 号查过, 查中, 号: d.phone, 老客户: 认出的, 只记现有, 领过: 领成话 || null, 放行: 号放行, 已转审批: 转审批号 === 查过键(d, 企业版), 叫法: b.customer, 可挑: 能挑老客户,
    只有名字: 能挑老客户 && !老客户 && hasVisibleText(d.客户.name) && 名对上 && !名查?.撞 && !取当前号们(d).length,
  });
  // 整页向导进不了老客户模式、团队版走原来的提示
  const 企态 = 企业版 && (!老客户 || 认出的);
  // 查重没回来不置灰（号码框一失焦就开查，置灰会把这一下点击吞掉）：点建好 里等结果
  const 领槽 = !老客户 && (态.槽 === "销售领取" || 态.槽 === "市场领取") ? 态.槽 : null;
  const [市场缺, set市场缺] = useState<string | null>(null);
  const 建不了 = 领槽 === "市场领取" ? 市场缺 : 企态 && 态.结果 !== "查重中" && !态.能存 ? 态.原因 : null;
  // 市场领取 / 重复咨询的槽：补的几格摆在判定行下面；交着锁住号码格
  const [槽下, set槽下] = useState<HTMLDivElement | null>(null);
  const [市场复制, set市场复制] = useState(false);
  const [槽忙, set槽忙] = useState(false);
  const 市场槽忙 = (v: boolean) => { set槽忙(v); set交中(v); };
  const 市场槽 = !领成话 && (态.槽 === "市场领取" || (企查?.ok === true && 企查.状态 === "重复" && !!企查.出口C && !号放行));
  // 市场领取 / 重复咨询办完：有填了但不记的，草稿只留那几样；没有就整份清
  const 市场办了 = (r: 提交结果, 记: 记哪几样) => {
    办了(r);
    if (r.办 !== "完了") return;
    const 稿面 = 读稿(); // 正在打、还没交给表单的几个字也算
    const 有剩 = 没记的(稿面, 起稿, 记, 附件们.length, b.customer).length > 0;
    set办完(true);
    丢稿(); set已存(false);
    const 剩 = { ...清掉记了的(稿面, 起稿, 记), 提交号: undefined };
    setD(剩); if (记.附件) set附件们([]); // 记下的清掉、下一个号不带走；没记的（含附件）留着
    if (有剩) 存草稿(全名, { 稿: { ...剩, phone: "" } });
  };
  const 要存 = 有要存的(d, 附件们.length, 带项目);
  const 键字 = 领槽 === "销售领取" ? (!要存 ? "领取" : 自动分出去 ? "领取并分出去" : 态.键字) : 企态 && 态.键字 === "存为草稿" ? 态.键字 : 自动分出去 && (d.phone.trim() || 老客户) ? "保存并分出去" : 企态 ? 态.键字 : "保存";
  // 三个槽的提交回调
  const 办了 = (r: 提交结果) => {
    if (r.办 === "没成") return void set交错(r.话);
    set领成话(r.话);
  };
  // 已建好 = 同一提交号、内容改过（给链接，草稿不清）；领客 = 领取并保存缺联系人时要问的那位
  const [已建好, set已建好] = useState<{ projectId: string; customerId?: string } | null>(null), [领客, set领客] = useState<可挑客户 | null>(null);
  // 「只记到现有项目」：项目那几格不会存，填过的点名；指定回复时间另写到选中的项目上，没写上才留（回复没记）
  const 只记沟通 = !!认出的 && 只记现有, 回复没记 = useRef("");
  const 查稿 = (o: 稿) => (只记沟通 ? 只记沟通时手填的(o, 起稿, 认出的!.name.slice(0, 项目名上限)) : o);
  const 不收: 记哪几样 = { 渠道: false, 对接人名: false, 附件: true, 项目: !只记沟通, 客户名: !!老客户 || d.客户.name.trim() === ((企查?.ok && 企查.撞?.name) || "") };
  const 算不记 = (o: 稿) => (老客户 || 领槽 === "销售领取" ? 没记的(查稿(o), 起稿, 不收, 附件们.length, b.customer) : []), 不记们 = 算不记(d);
  const 收稿 = () => {
    const 稿面 = 读稿(), 有剩 = 算不记(稿面).length > 0 || !!回复没记.current;
    set办完(true); 丢稿(true); set已存(false);
    if (有剩) 存草稿(全名, { 稿: 剩下的稿(稿面, 起稿, !!不收.客户名, 只记沟通 ? 剩下的项目(查稿(稿面), 稿面, !!回复没记.current) : undefined) });
  };
  // 从选框里挑好老客户进来的（pr.old）：一打开就按挑中那一位带业务线（项目开关是「开」，带项目本来就开着）
  const 起手带过 = useRef(false);
  useEffect(() => {
    if (起手带过.current || !能挑老客户 || !老起手) return;
    起手带过.current = true;
    带客户业务线(老起手);
    // 只认打开那一下
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const 错 = (g: 格) => (显错 ? 差们.find((x) => x.格 === g)?.话 : undefined) ?? (格拒?.格 === g ? 格拒.话 : undefined);
  const 红 = (g: 格) => (错(g) ? ("error" as const) : undefined);

  // 设计语言 E1（D03）：滚过去，焦点也跳到这一格（等红字画出来再挪；不让 focus 自己跳着滚，滚动照上面这一下）
  //「号码类型」和号码拼在「联系方式」一格里（没有自己的 data-ge），滚到那一格、焦点落在标红的类型框上
  const 滚到 = (g: 格) => {
    const 选 = `[data-ge="${g === "号码类型" ? "号码" : g}"]`;
    露出格(document.querySelector(选)); document.querySelector(选)?.scrollIntoView({ block: "center", behavior: 滚法() });
    // 微任务而不是 setTimeout：点保存同一拍里 set显错 的重绘先排上，这里排在它后面，红框画好就聚焦；用 setTimeout 的话，；红字已经出来了焦点还没到（空名点保存后立刻读焦点是空的）
    const 聚 = () => 格里该聚焦的(document.querySelector(选))?.focus({ preventScroll: true });
    queueMicrotask(聚);
    window.setTimeout(聚, 0); // 兜底：重绘没赶在微任务前时再落一次（已在位则不动）
  };

  /** 服务端拒绝落到格：对得上摆着的那一格就写在格下面并滚过去；对不上写底栏上面一行（话一字不改） */
  const 落交错 = (原因: string) => {
    if (原因.includes(二次新建已转审批话)) set转审批号(查过键(dRef.current, 企业版));
    const 名 = 是缺手机号(原因) ? null : 找字段(原因, 向导字段对照, (n) => !!document.querySelector(`[data-ge="${n[0] === "号码类型" ? "号码" : n[0]}"]`));
    if (!名) return void set交错(原因);
    set交错("");
    set格拒({ 格: 名[0] as 格, 话: 原因 });
    滚到(名[0] as 格);
  };

  // 手动「查重」：号码、客户名都查一遍
  const 手动查重 = () => {
    void 查号();
    if (企业版 && d.客户.name.trim()) void 查名();
  };

  const 确认终止 = () => 问后果({ 题: "确认终止这条线索？", 后果: [{ 标: "之后", 级: "危", 话: 终止确认话 }], 是: "确认终止", 否: "再想想", 做: () => undefined });

  // 点「建好」：按钮不变灰；缺的格就地标红、滚到第一格。号码、客户名没查过的先查（离开输入框就查了，这里兜底）
  const 点建好 = async (第几下 = 0) => {
    // 连点两下只认第一下
    if (交中 || 建好了 || 点着.current) return;
    点着.current = true;
    const 按下 = 第几下 ? 按下的字.current : null; 按下的字.current = null; // 键盘触发（0）没有「按下」，按当前的字办
    try { await 办这一下(按下, 第几下 > 1); } finally { 点着.current = false; }
  };
  const 办这一下 = async (按下: string | null, 连击: boolean) => {
    set显错(true);
    set格拒(null); set已建好(null);
    if (企业?.没角色) return;
    if (企态 && 态.键字 === "存为草稿") return 连击 || (按下 && 按下 !== 键字) ? 滚到("号码") : 离开();
    // 领取类、只记到现有项目：走槽的提交，建档 / 建项目那几格的必填不拦
    if (领槽 || (认出的 && 只记现有)) { if (领槽 !== "销售领取" || !要存) set显错(false); return 槽.current?.提交(); }
    if (差们.length) return 滚到(差们[0].格);
    if (市场判定要交 && d.市场判定?.去向 === "终止" && !(await 确认终止())) return;
    if (认出的) return 槽.current?.提交();
    if (老客户) return void 给老客户建(老客户);
    let 稿面: 稿 | null = d;
    if (!号查过) 稿面 = await 查号(d);
    else if (号拦) 稿面 = null;
    if (!稿面) return 滚到("号码");
    // 查号、查名都要等服务端，这阵打的字也要进提交：名字按当前稿查，查完又改了就再查那个名字
    let 查过名 = 名对上 ? d.客户.name.trim() : 读稿().客户.name.trim();
    if (企业版 && !(名对上 ? !名拦 : await 查名(查过名))) return 滚到("客户名");
    while (企业版 && 读稿().客户.name.trim() !== 查过名) {
      查过名 = dRef.current.客户.name.trim();
      if (!(await 查名(查过名))) return 滚到("客户名");
    }
    const 现 = 提交用稿(读稿(), 稿面);
    if (!现) return 滚到("号码");
    if (市场判定要交 && 现.市场判定?.去向 === "终止" && d.市场判定?.去向 !== "终止" && !(await 确认终止())) return; // 等查号时才改成终止的
    // 等查号、查名这阵删掉的必填，按屏幕上这一版再算一遍（T-1367）
    const 缺 = 还差们(现, 带项目, 要下一步, 企业, false, false, false, 我?.id);
    if (缺.length) return 滚到(缺[0].格);
    void 提交(现);
  };

  /** 老客户新增项目：走客户页「新增项目」同一个服务端动作（限定层、同事只读、公海先领取、业务角色都在那里判） */
  /** 同名项目已经提示过的那一位 + 那个名字：同一个再点一次才照建，换了名字重新提示 */
  const 同名看过 = useRef("");
  const 给老客户建 = async (客: 可挑客户, 首联?: { 联系人Id?: string; 记进程?: boolean }, 领?: boolean) => {
    set交中(true);
    set交错(""); set交错挂靠(null); set已建好(null); 问.起();
    const 负责人 = 企业 && !要选负责人(d, 企业) ? 我?.id ?? "" : d.项目.ownerId;
    try {
      const 这次 = { 分配方式: d.项目.分配方式 ?? null, 业务线: 区域定线中(d, 带项目, 企业) ? null : d.项目.业务线 ?? null };
      // 指定时间分配（PR3）：现在不转，到点才分，这会儿不问一起转
      const 定时 = 定时值(d, 企业);
      if (定时 === null && !(await 问一起转(() => 建项目带走的项目(客.id, { ownerId: 负责人 || null, ...这次 })))) return void set交错("没建：一起转的项目还没确认");
      const 这名 = `${客.id}:${d.项目.name.trim()}`;
      const 项目 = {
        name: d.项目.name, ownerId: 负责人 || null, 分配方式: d.项目.分配方式 ?? null, 业务线: 这次.业务线,
        // 项目渠道另选了才交；没选服务端带客户来源（P-删-03 建时可选）
        ...(d.项目.渠道 ? { channelId: d.项目.渠道 } : {}),
        ...(区域定线中(d, 带项目, 企业) && d.项目.分配方向 ? { 分配方向: d.项目.分配方向 } : {}),
        ...(d.项目.所在地 ? { 所在地: d.项目.所在地 } : {}),
        指定回复开始: d.项目.指定回复开始 ?? null, 指定回复结束: d.项目.指定回复结束 ?? null,
        ...(定时 ? { 定时分配: 定时 } : {}),
        ...(市场判定要交 ? { 市场判定: 判定交(d.市场判定) } : {}),
      };
      const 发 = {
        customerId: 客.id, 提交号: 取号(), 照建: 同名看过.current === 这名,
        ...(联系人Id ? { 联系人Id } : {}),
        ...首联,
        跟进: { ...d.跟进, method: 对得上的方式(d.跟进.type, d.跟进.method), ...(带项目 ? {} : { 节点: undefined }) },
        ...(附件们.length ? { 要传附件: true, 附件摘要: 附件of(附件们) } : {}),
      };
      const r = await (领 ? 领取并保存({ ...发, ...(带项目 ? { 项目 } : {}) }) : 给客户建项目({ ...发, 项目 }));
      if (!r.ok && r.已建好) { set已建好(r.已建好); return void set交错(r.error); }
      问.收(r, 首联);
      if (!r.ok && r.同名项目) 同名看过.current = 这名;
      set领客(领 && !r.ok && r.缺联系人 ? 客 : null);
      if (!r.ok) return void (r.缺联系人 ? set交错(r.error) : 落交错(r.error));
      收稿();
      set建好了(true);
      const 看不到 = !!r.看不到客户了;
      const 附件话 = await 传首条附件(r); 提醒未计入(r, undefined, d.跟进.content); // 首条沟通不算有效沟通：弹同一个弹窗（审后修 4）
      const 话 = [看不到 ? r.提示 ?? `${b.customer}已转出` : r.提示, 附件话].filter(Boolean).join("；") || null;
      await 读完再走(话, !!r.转走 && !附件话, () => {
        弹窗?.关();
        // 客户转给了销售、我看不到了：回来处那张列表（留着刷新就是 404）；项目分走了：留在原页刷新；
        // 不然落到这位客户、停在新项目；本来就在这位客户页上的换地址不加历史
        if (看不到) return void 去页.push(离开记录去哪(window.location.pathname, "/customers"));
        if (r.转走) return void router.refresh();
        // 待客户负责人确认的项目藏着、客户页看不到：直接去项目页（那里给建的人看「待某某确认 · 还剩 N 小时」）
        if (r.待确认) return void 去页.push(`/projects/${encodeURIComponent(r.projectId)}`);
        const 去 = `/customers/${encodeURIComponent(客.id)}?project=${encodeURIComponent(r.projectId)}`;
        if (锁客户) 去页.replace(去, { scroll: false });
        else 去页.push(去);
      }, 看不到 ? "返回" : undefined);
      return true as const;
    } catch (出错) {
      set交错(动作出错话(出错, "没建成，请稍后再试；填过的还在"));
    } finally {
      set交中(false);
    }
  };

  const 记现有好了 = async (客户id: string, projectId: string, 话: string | null) => {
    收稿();
    set建好了(true);
    const 回复话 = 回复没记.current && `沟通记上了，指定回复时间没记上（${回复没记.current}），已留在草稿里`;
    await 读完再走([话, 回复话].filter(Boolean).join("；") || null, false, () => {
      弹窗?.关();
      去页.push(`/customers/${encodeURIComponent(客户id)}?project=${encodeURIComponent(projectId)}`);
    });
  };

  const 提交 = async (稿面: 稿) => {
    set交中(true);
    set交错(""); set交错挂靠(null);
    // 企业版不是「指定分配」的：先建在我名下（服务端也这么改），建好再按分配方式转走
    const 负责人 = 企业 && !要选负责人(稿面, 企业) ? 我?.id ?? "" : 稿面.项目.ownerId;
    const { 渠道: 项目渠道, 业务线手选: _手选, ...项目稿 } = 稿面.项目;
    // 只建客户 + 市场成员：项目分配方式；方向 = 客户业务线（服务端按它定，F-063），不再单独交分配方向
    const 只建方式 = 稿面.只建分配?.方式;
    const 只建交 = 企业 && 摆只建分配(带项目, 企业) && 只建方式 !== undefined
      ? { 分配方式: 只建方式, ...(企业.市场判定 ? { 市场判定: 判定交(稿面.市场判定) } : {}) }
      : null;
    void _手选;
    const 客户稿 = {
      // 企业版：选的不是手机号的，电话空着，号码按 企业号码 交（saveCustomer 按类型存、再查一次重）
      name: 稿面.客户.name, phone: 企业版 && 稿面.号码类型 !== "手机号" ? "" : 稿面.phone,
      ...(企业版 ? { 企业号码: { 类型: 稿面.号码类型 ?? "", 值: 稿面.phone } } : {}),
      school: 稿面.客户.school || null, grade: null, major: null,
      followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: 稿面.客户.remark || null,
      // 带项目：团队版客户记在项目负责人名下，企业版客户归谁由 建档向导 定（P-转-03、X-18）；
      // 只建客户：客户负责人默认自己、可改（P-界面-33），企业版普通销售只能是自己（saveCustomer 同样落到自己）；市场成员选了项目分配方式（11-18）：指定分配 = 客户负责人那一格选的那位，自动 / 暂不分配 = 自己（服务端同样落到自己）
      salesOwnerId: 带项目 ? 负责人 || null : 只建交 && 只建交.分配方式 !== 0 ? 我?.id || null : 稿面.客户负责人 || 我?.id || null,
      ...(只建交 ? { 项目分配: 只建交 } : {}),
      channelId: 企业 ? 稿面.客户.渠道 || null : null,
      // 渠道触点（P-渠道-08）：选了客户介绍才带介绍人（P-渠道-09）
      referrerCustomerId: 企业 && 稿面.客户.触点 === 客户介绍触点 ? 稿面.客户.介绍人 || null : null,
      ...(企业 ? { touchpoint: 稿面.客户.触点 || null } : {}),
      // 只建客户：客户业务线必填（M-必填-13），开了项目由服务端跟项目的业务线走。
      // 客户地址三格填了就交（saveCustomer 规整地址；分配方向先看它，审核 11-18 P1-2）
      ...(企业 ? 向导企业资料(带项目 ? undefined : (稿面.项目.业务线 ?? null), 向导客户地址值(稿面.客户.地址)) : {}),
    };
    const 跟进 = 企业
      ? { ...稿面.跟进, method: 对得上的方式(稿面.跟进.type, 稿面.跟进.method), ...(带项目 ? {} : { 节点: undefined }) }
      : { type: 稿面.跟进.type, content: 稿面.跟进.content, occurredAt: 稿面.跟进.occurredAt, 下一步时间: 能填下一步 ? 稿面.跟进.下一步时间 : null };
    // 企业版：第一行下面多加的号码跟着主要联系人交（空行丢掉）；没加就不带这一格，和原来一样
    const 更多 = 企业版 ? (稿面.更多号码 ?? []).filter((x) => x.value.trim()).map((x) => ({ kind: x.kind ?? "", value: x.value })) : [];
    const 联系人 = 更多.length ? { ...稿面.联系人, 号码们: 更多 } : 稿面.联系人;
    try {
      const r = await 问单位名再存(async (确认单位名) => { const 客户 = { ...客户稿, 确认单位名 }; return 带项目
        ? await 建档向导({
          客户,
          联系人,
          项目: {
            ...项目稿, 定时分配: 定时值(稿面, 企业), amount: 稿面.项目.amount ?? 0, ownerId: 负责人 || null, 分配方式: 企业 ? 稿面.项目.分配方式 ?? null : undefined,
            // 业务线（11-01 清单 A1，手动选）：企业版总是传（没选 = null）；团队版不传
            // 市场成员选自动分配：不交，服务端按客户区域定（P-转-26）
            业务线: 企业 ? (区域定线中(稿面, 带项目, 企业) ? null : 稿面.项目.业务线 ?? null) : undefined,
            // 分配方向（11-18）：人改过才交，没改服务端按同一顺序算默认
            分配方向: 企业 && 区域定线中(稿面, 带项目, 企业) ? 稿面.项目.分配方向 ?? null : undefined,
            // 市场判定（E-951）：开关开着的市场成员才交；服务端同样按开关和市场成员认
            ...(企业?.市场判定 ? { 市场判定: 判定交(稿面.市场判定) } : {}),
            // 项目来源：没另选就跟客户的渠道（服务端 项目来源默认 同一个规矩）；团队版不传
            ...(企业 ? { channelId: 项目渠道 || 稿面.客户.渠道 || null } : {}),
          },
          跟进,
          向导页: true, ...换.交(查过键(稿面, 企业版)),
          ...(附件们.length ? { 要传附件: true, 附件摘要: 附件of(附件们) } : {}),
        })
        : await 建档只建客户({ 客户, 联系人, 跟进, ...换.交(查过键(稿面, 企业版)), ...(附件们.length ? { 要传附件: true, 附件摘要: 附件of(附件们) } : {}) }); });
      if (!r.ok && "同号协同" in r) {
        // 同号再次录入：没新建，记录已写进现有项目（查重之后才有人录同号时走到这）。那句写在底栏上面，点「知道了」再关框
        丢稿(true);
        set建后话({ 话: r.error, 警: false });
        set知道了(() => () => {
          弹窗?.关();
          if (弹窗) router.refresh();
          else router.push(新线索 || 企业版 ? "/leads" : "/projects");
        });
        return;
      }
      // 填的这段时间有人录了同名客户（saveCustomer 按名字挡）：就地摆出负责人和申请挂靠
      const 名撞 = !r.ok && "撞号" in r ? (r.撞号 as 名撞结论 | undefined) : undefined;
      if (!r.ok && 名撞 && ("我名下" in 名撞 || "公海同名" in 名撞 || 名撞.撞.键类型 === "客户名" || 名撞.撞.键类型 === "公司名")) {
        set名查({ 名: 稿面.客户.name.trim(), 号键: 取当前号们(稿面).join("|"), 撞: 名撞, 提示: r.error });
        滚到("客户名");
        return;
      }
      if (!r.ok) {
        if (名撞 && "撞" in 名撞) { set交错(r.error); set交错挂靠(名撞.撞); } else 落交错(r.error);
        return;
      }
      丢稿(true);
      set建好了(true);
      const 转走 = "转走" in r && !!r.转走;
      // 首条沟通的截图 / 附件：带项目的挂在新项目的首条沟通上；只建客户的首条沟通挂在潜客培育项目上，同样凭票传（企业版才摆挑选）
      const 附件话 = [await 传首条附件(r), await 传名片原图(r)].filter(Boolean).join("；") || null; 提醒未计入(r, undefined, 跟进.content);
      const 话 = ["提示" in r ? r.提示 : null, 附件话].filter(Boolean).join("；") || null;
      await 读完再走(话, 转走 && !附件话, () => {
        弹窗?.关();
        // 分走了 / 进了公海，项目不在我名下：回线索列表（弹窗里建的：留在原页刷新）
        if (转走) return void (弹窗 ? router.refresh() : router.push(新线索 ? "/leads" : "/projects"));
        // 弹窗里建的落到新客户页（企业版停在这个项目的页签，客户详情合并 11-12）；整页建档照旧进项目详情
        if (!r.projectId) return void 去页.push(`/customers/${r.customerId}`);
        // 整页建的：服务端给了项目页会跳去的地址（r.去）就直接去，不经过 /projects/<id> 的重定向
        去页.push(弹窗 && 企业版 ? `/customers/${r.customerId}?project=${r.projectId}` : ("去" in r && r.去) || `/projects/${r.projectId}`);
      });
    } catch (出错) {
      set交错(动作出错话(出错, "没建成，请稍后再试；填过的还在"));
    } finally {
      set交中(false);
    }
  };

  // 草稿每改一格就存了（存草稿），这里只是走开。弹窗关掉不弹提示（角落「已存草稿」看得见，原型 cr.draft）
  const 离开 = () => {
    if (弹窗) return 弹窗.关();
    // 整页向导（现在只剩测试里用，app 里都是弹窗）：草稿存了看得见（角落「✓ 已存草稿」），走开不弹提示（原型 cr.draft）
    router.push(新线索 || 企业版 ? "/leads" : "/projects");
  };

  const 重来 = () => {
    丢稿(); 清名片待传();
    set号认老(null); set只记现有(false); set老客户(null);
    setD(新稿());
    set已查(null);
    set撞(null);
    set企查(null);
    set领成话("");
    set名查(null);
    set显错(false);
    set已存(false);
    set接着填(false);
  };

  // 所在地给的业务线建议（11-02）：只提示，提交 = 人确认了
  const 新建锁 = useCreateLineLock(!!企业)(带项目 ? d.项目.分配方式 : d.只建分配?.方式);
  const 线锁 = 新建锁.锁;
  // 负责人只列所选业务线的人；改了业务线、人对不上就清空（T-0605）
  const 项目同线 = useSameLineOwner({
    要: !!企业 && 带项目 && 要选负责人(d, 企业), 线: d.项目.业务线, 负责人: d.项目.ownerId, 我id: 我?.id, 候选表: 企业?.指定候选表, 自己放行: !!老客户,
    清空: () => 改("项目", { ownerId: "" }),
  });
  const 客户同线 = useSameLineOwner({
    要: !!企业 && 摆客户负责人(d, 带项目, 企业), 线: d.项目.业务线, 负责人: d.客户负责人 ?? 我?.id, 我id: 我?.id, 候选表: 企业?.指定候选表,
    // 线是预填的、退回本人事业部是因为号码空着 / 还没输完整：先不算改线，不清已选的人
    线没定: 只建预填中 && !(只建方向默认.来源 === "区域" || 只建方向默认.来源 === "电话") && ((原稿.号码类型 || "手机号") === "手机号" || 取当前号们(原稿).length > 0),
    清空: () => 改("客户负责人", ""),
  });
  const 线提示 = 企业 && 带项目 ? 所在地提示(建议业务线(d.项目.所在地), d.项目.业务线) : null;
  // 指定回复时间晚于预计回收日（开了超时回收：起点日 + 所选进程的天数；下一步时间只提醒、不改回收日，11-18）：黄条提示，不拦
  const 预估天数 = 企业?.回收预估 && d.跟进.节点 ? (d.项目.业务线 === "外贸" ? 企业.回收预估.外贸 : 企业.回收预估.内贸)[d.跟进.节点] : 0;
  const 回复警 = 企业?.回收预估 && 带项目 && 预估天数 > 0
    ? 回复晚于回收(北京墙钟转时刻(d.项目.指定回复开始), 北京墙钟转时刻(d.项目.指定回复结束), dayjs(企业.回收预估.起点日).add(预估天数, "day").format("YYYY-MM-DD"))
    : null;
  // 指定分配时间晚于指定回复时间（PR3）：黄条提示，不拦
  const 定时 = 带项目 ? 定时值(d, 企业) : null;
  const 分配警 = 定时 ? 分配晚于回复(北京墙钟转时刻(定时), 北京墙钟转时刻(d.项目.指定回复开始), 北京墙钟转时刻(d.项目.指定回复结束)) : null;
  const 一格 = (g: 格 | null, label: React.ReactNode, el: React.ReactNode, 必填 = false, 宽 = false, 注?: React.ReactNode, 注常显 = false) => (
    <label className={宽 ? "cr-field cr-wide" : "cr-field"} data-ge={g ?? undefined}>
      <span className="cr-label">{必填 && <span className="cr-req">* </span>}{label}</span>
      {el}
      {g && 错(g) ? <span className="cr-err" role="alert">{错(g)}</span> : null}
      {注 && (!(g && 错(g)) || 注常显) ? <span className="cr-note">{注}</span> : null}
    </label>
  );
  const 有回复时间 = !!(d.项目.指定回复开始 || d.项目.指定回复结束);
  const 只记沟通位 = !!认出的 && 只记现有, 记到项 = 记到哪个((老客户 && 老客户区域?.id === 老客户.id && 老客户区域.资料?.项目们) || [], 记到选); const 接 = useWizardNoReach({ 项目id: 只记沟通位 ? 记到项?.id : undefined, 附件们, 下一步: { 读: () => d.跟进.下一步 ?? "", 写: (v) => 改("跟进", { 下一步: v }) } });
  const 回复格 = 企业 && (<>{一格(null, <>指定回复时间<InfoTip text={只记沟通位 ? "选填，按北京时间：记到上面选的项目上" : 带项目 ? "选填，按北京时间：指定什么时候回复客户" : "选填，按北京时间；记在项目上，填了会打开「有项目」"} /></>, (
    <ReplyWindowInput
      栅格
      value={{ 开始: d.项目.指定回复开始 ?? null, 结束: d.项目.指定回复结束 ?? null }}
      onChange={(v) => {
        改("项目", { 指定回复开始: v.开始, 指定回复结束: v.结束 });
        // 回复时间记在项目上：没开项目时填了就打开（11-18）
        if (!带项目 && !只记沟通位 && (v.开始 || v.结束)) set带项目(true);
      }}
    />
  ), false, true, 只记沟通位 ? 回复换话(记到项, d.项目) : !带项目 && 有回复时间 ? "回复时间记在项目上：没开项目不存，填了会打开「有项目」" : undefined)}{!只记沟通位 && <div className="cr-wide"><AssignReplyHint 方式={带项目 ? d.项目.分配方式 : d.只建分配?.方式} ownerId={带项目 ? d.项目.ownerId : d.客户负责人 || undefined} 定时={带项目 ? d.项目.定时分配 : undefined} 已填={有回复时间} /></div>}</>);
  // 市场成员选自动分配（P-转-26，11-18）：业务线换成可改的「分配方向」，默认按 客户区域 → 项目所在地 → 电话 → 本人事业部；
  // 老客户的区域、电话由服务端算好（新项目分配数据），新客户按这一屏填的号现算；人改过就按改的
  const 老的 = 老客户 && 老客户区域?.id === 老客户.id ? 老客户区域 : null;
  // 后售培育（P-界面-63）：挑的老客户名下有订单阶段在途或交付结清的，「当前进程」的潜客培育那一项写后售培育；value 照旧潜客培育（存的不变）
  const 后售中 = !!老的?.后售;
  /** 项目渠道的默认：老客户 = 这位客户的来源渠道（服务端取），新客户 = 这一屏选的渠道 */
  const 客户渠道 = 老客户 ? (老的?.渠道 ?? null) : (d.客户.渠道 || null);
  const 方向默认 = 默认分配方向({
    客户线: 老的?.线 ?? null, 项目: d.项目.所在地 ?? null, 电话线: 老的?.电话线 ?? null,
    // 新客户：这一屏填的客户地址（审核 11-18 P1-2）先于项目所在地
    客户: 老客户 ? null : 向导客户地址值(d.客户.地址),
    号们: 老客户 ? [] : [
      ...取当前号们(d),
      // 只留了 WhatsApp 的，电话那步按国际号读（审核 11-18 P1-6，服务端同一个 电话定线）
      ...(d.更多号码 ?? []).filter((x) => x.kind === "whatsapp" && x.value?.trim()).map((x) => ({ whatsapp: x.value })),
    ],
    本人线: 企业?.本人线 ?? null,
  });
  /*
    没开项目（只建客户）+ 市场成员：「项目分配方式」（11-18）——客户自带的潜客培育项目怎么分，和客户档案上的「分配方式」（内部键 assignWay）不是一回事。
    指定分配 = 下面客户负责人选谁给谁；自动分配 = 建好按分配方向（按岗位的市场成员）/ 客户业务线分出去；暂不分配 = 记在自己名下
  */
  const 只建摆 = 摆只建分配(带项目, 企业);
  const 只建方式 = 只建摆 ? d.只建分配?.方式 : undefined;
  const 提前拦负责人 = 向导提前拦负责人({ 企业: !!企业, 带项目, 要选负责人: !!企业 && 要选负责人(d, 企业), 分配方式: d.项目.分配方式, 项目负责人: d.项目.ownerId, 只建方式, 客户负责人: d.客户负责人, 我: 我?.id }); // 接收关着时的提前提示
  const 只建说明 = 只建方式 === 0 ? `${b.customer}和潜客培育项目一起给下面选的负责人`
    : 只建方式 === 1 ? (企业?.按区域 ? 区域分配说明 : 分配说明[1]) : 只建方式 !== undefined ? (市场判定要交 && d.市场判定?.去向 === "终止" ? undefined : 分配说明[只建方式]) : "自动建的潜客培育项目怎么分";
  // 市场判定（E-951，Even 12-18）：不再摆「合不合格」，分配方式下拉多一项「终止」；选了终止才多出「终止原因」一格（分配方式后面）
  const 判改 = (n: 判定稿) => 改("市场判定", n);
  const 选市场分配 = (v: number | "终止") => { const r = 选分配后(v, d.市场判定); 改("市场判定", r.稿); if (带项目) 改("项目", { 分配方式: r.分配方式 }); else 改("只建分配", { 方式: r.分配方式 }); };
  const 判定格节点 = 市场判定要交 ? 判定格们(d.市场判定, 判改, { 状态: 错("市场判定") ? "error" : undefined }).map((c) => (
    <Fragment key={c.key}>{一格("市场判定", c.label, c.el, c.必填, false, c.注)}</Fragment>
  )) : null;
  const 只建分配格 = 只建摆 && 一格("项目分配", "项目分配方式", (
    <Select
      className="cr-full"
      aria-label="项目分配方式"
      data-testid="cust-assign-mode"
      status={红("项目分配")}
      value={市场判定要交 ? 判显值(d.市场判定, 只建方式) : 只建方式}
      placeholder="选分配方式"
      options={市场判定要交 ? 市场分配选项(只建分配们(企业)) : 只建分配们(企业).map((x) => ({ value: x.i, label: x.名 }))}
      onChange={(v: number | "终止") => (市场判定要交 ? 选市场分配(v) : 改("只建分配", { 方式: v as number }))}
    />
  ), true, false, 只建说明);
  // 业务线预填说明（只建客户页，F-063）：预填值和来源见上面 只建方向默认
  const 只建预填说明 = 只建预填中 ? (只建方向默认.线
    ? (只建方向默认.来源 === "本人" ? `没填国家地区和电话，按你的事业部（${只建方向默认.线}）预填，可改` : `${方向来源说明(只建方向默认).split("：")[0]}预填为${只建方向默认.线}，可改`)
    : "判不出内贸 / 外贸，请选业务线") : null;
  const 业务线格 = 企业 && (区域定线中(d, 带项目, 企业) ? 一格("业务线", <>分配方向<InfoTip text="中国大陆 → 内贸销售，其余（含港澳台）→ 外贸销售，可以改" /></>, (
    <Select
      className="cr-full"
      aria-label="分配方向"
      data-testid="wizard-direction"
      value={d.项目.分配方向 ?? 方向默认.线 ?? undefined}
      placeholder="内贸 / 外贸"
      options={两条线.map((x) => ({ value: x, label: x }))}
      onChange={(v) => 改("项目", { 分配方向: v ?? null })}
    />
  ), false, false, <span data-testid="wizard-direction-why" className={d.项目.分配方向 || 方向默认.线 ? undefined : "cr-warn"}>{d.项目.分配方向 && d.项目.分配方向 !== 方向默认.线 ? `你改成了${d.项目.分配方向}（默认${方向默认.线 ? 方向来源说明(方向默认) : "不限"}）` : 方向来源说明(方向默认)}</span>) : 一格("业务线", 带项目 ? <>业务线<InfoTip text="自动分配只分给这条线的销售；暂不分配 = 留在新线索等人指派。客户没另选时也记成这条线" /></> : "业务线", (
    <QuickPopup 手机={手机}><Select
      className="cr-full"
      aria-label="业务线"
      data-testid="wizard-bizline"
      status={红("业务线")}
      value={d.项目.业务线 || undefined}
      placeholder="内贸 / 外贸 / 暂不分配"
      options={置顶(线下拉选项(线锁, 老客户 ? d.项目.业务线 : null), 企业?.常用?.业务线)}
      onChange={(v) => 改("项目", { 业务线: v ?? null, 业务线手选: true })}
    /></QuickPopup>
  ), true, false, 带项目
    ? <>{新建锁.话 && <span data-testid="wizard-bizline-lock">{新建锁.话}{线提示 ? "；" : ""}</span>}{线提示 && <span data-testid="wizard-bizline-hint" className={线提示.同 ? undefined : "cr-warn"}>{线提示.话}</span>}</>
    : 新建锁.市场 && 新建锁.话 ? <span data-testid="wizard-bizline-lock">{新建锁.话}</span>
    : 只建预填说明 ? <span data-testid="cust-bizline-prefill-why" className={只建方向默认.来源 === "区域" || 只建方向默认.来源 === "电话" ? undefined : "cr-warn"}>{只建预填说明}{只建方式 === 1 ? "；自动分配按这里选的业务线分" : ""}</span> : `${b.customer}的业务线；以后开项目时默认带上`));
  const 未完 = 显错 && 差们.length > 0;
  /*
    企业版：第一行号码下面能再加几行（类型 + 号码，照联系人表单「加一个联系方式」，连第一行最多 每人最多号码 行）。
    类型同 AI 新线索卡（号码类型字典默认八种）。这几行不在这里查重：交的时候服务端按联系人表单那套验格式，
    手机、邮箱、微信、阿里国际站ID 和第一行同一套全公司查重，其余只验格式，都记在主要联系人身上
  */
  const 更多号码 = d.更多号码 ?? [];
  // 不走 改：它把对象格合并进去，数组会被摊成对象
  const 改更多 = (变: (们: 多的号[]) => 多的号[]) => {
    静改((o) => ({ ...o, 更多号码: 变(o.更多号码 ?? []) }));
    set已存(true);
  };
  const 更多号码格 = (
    <div className="cr-wide cr-more-nums" data-ge="更多号码" data-testid="wizard-more-numbers">
      {更多号码.map((x, i) => (
        <Space.Compact key={i} className="cr-full">
          <Select
            className="cr-type"
            aria-label={`第 ${i + 2} 个号码类型`}
            placeholder="号码类型"
            status={错("更多号码") && x.value.trim() && !x.kind ? "error" : undefined}
            value={x.kind}
            options={线索号码种类.map((k) => ({ value: k.kind, label: k.名 }))}
            onChange={(v) => 改更多((们) => 们.map((y, j) => (j === i ? { ...y, kind: v } : y)))}
          />
          <Input
            aria-label={`第 ${i + 2} 个号码`}
            value={x.value}
            placeholder="号码或账号"
            maxLength={号码上限}
            onChange={(e) => { const value = e.target.value; 改更多((们) => 们.map((y, j) => (j === i ? { ...y, value } : y))); }}
          />
          <Button icon={<MinusCircleOutlined />} aria-label={`去掉第 ${i + 2} 个号码`} onClick={() => 改更多((们) => 们.filter((_, j) => j !== i))} />
        </Space.Compact>
      ))}
      {更多号码.length + 1 < 每人最多号码 && (
        <Button type="link" className="cr-add-num" icon={<PlusOutlined />} onClick={() => 改更多((们) => (们.length + 1 < 每人最多号码 ? [...们, { kind: 第一行的kind(d.号码类型), value: "" }] : 们))}>
          加一个号码
        </Button>
      )}
      {错("更多号码") && <span className="cr-err" role="alert">{错("更多号码")}</span>}
    </div>
  );

  return (
    <打字把手.Provider value={把}>{后果框}
    <ConfigProvider componentDisabled={!!问.忙 || undefined}><div className="cr-sheet">
      {!弹窗 && (
        <PageHead
          title={新线索 || 企业版 ? "新线索" : "新建项目"}
          subtitle={新线索 || 企业版 ? "建好后是一个线索阶段的项目" : `一次建好${b.customer}、联系人、项目和第一次沟通；中途离开会存成草稿`}
        />
      )}
      {接着填 && (
        // 全站同一句（lib/form-draft.ts 带回话）：已带回 + 清空
        <div className="cr-alert"><DraftHint 附件={带回附件} on清空={重来} 紧凑 /></div>
      )}
      {企业?.没角色 && <Alert type="warning" showIcon className="cr-alert" title={没业务角色不能新建话} data-testid="wizard-no-role" />} {企业版 && !老客户 && <WizardPrefill key={名片代()} 稿={d} 企业版={企业版} 同事={users.map((u) => u.name)} 填={(并, 后) => { 静改(并); 改("客户", {}); if (后.phone !== d.phone) void 查号(后); if (企业版 && 后.客户.name !== d.客户.name) void 查名(后.客户.name.trim()); }} />}

      <section className="cr-sec" aria-label={b.customer}>
        <div className="cr-sec-head">
          <b>{b.customer}</b>
          <span className="cr-sp" />
          {老客户
            ? 号认老 ? <Button size="small" type="link" disabled={交中} onClick={换号码}>换号码</Button> : (锁客户 ? null : <Button size="small" type="link" onClick={() => { 退老(); set老客户(null); set联系人Id(undefined); }}>换</Button>)
            : <WhyOff why={企业?.没角色 && 没业务角色不能新建话} placement="topRight"><Button size="small" type="link" loading={查中 || 名查中} disabled={!!企业?.没角色 || 领中 || 槽忙} onClick={手动查重}>查重</Button></WhyOff>}
        </div>
        {查错 && <div role="alert" className="cd-task-err">{查错}</div>}
        {老客户 && !认出的 ? (
          <div className="cr-old cr-rise" data-testid="wizard-old-customer">
            <Tag color="green">已有{b.customer}</Tag>
            <span className="cr-old-name" title={[老客户.name, 老客户.附注].filter(Boolean).join(" · ")}>{老客户.name}{老客户.附注 ? ` · ${老客户.附注}` : ""}</span>
          </div>
        ) : null}
        {认出的 && <本人另建 查={企查} 另建了={另建了} 号={{ 类型: d.号码类型 ?? "", 值: d.phone.trim() }} 带={(人) => { 退认老(); 换.带(人); }} />}
        {换.带人 && <带人条 人={换.带人} 不带={() => { const c = 企查?.ok ? 企查.撞 : null; 换.撤(); if (c?.id) { set号认老(c.id); 记到我名下({ 客户id: c.id, 客户名: c.name ?? "" }); } }} />}
        {认出的 && (
          <OwnCustomer ref={槽} 态={态} 客户id={认出的.id} 资料={老的?.资料} 项目id={记到项?.id} set选的={set记到选} 只记现有={只记现有} set只记现有={(v) => { set只记现有(v); set带项目(!v); set交错(""); }} 建项目={() => void 给老客户建(认出的)}
            内容={d.跟进.content} 附件们={附件们} set交中={set交中} 办了={办了} 记好了={(pid, 话) => void 记现有好了(认出的.id, pid, 接.好话(话))}
            记沟通={async (pid) => { set已建好(null); const r = await 接.记((通, 版) => 记到现有项目(取号(), pid, { ...d.跟进, method: 对得上的方式(d.跟进.type, d.跟进.method) }, 附件们.length ? 附件of(附件们) : undefined, 认出的.id, 企业 ? d.项目 : undefined, 记到项, 通, 版)); 回复没记.current = (r.ok && "回复没记" in r && r.回复没记) || ""; if (!r.ok && "已建好" in r && r.已建好) set已建好(r.已建好); return r; }} />
        )}
        {不记们.length > 0 && <span className="cu-said cu-said-err" data-testid="wizard-unrecorded">已填的 {不记们.join("、")} 不会记到这位{b.customer}上</span>}
        {老客户 ? null : <div className="cr-grid" data-claim-only={!态.摆.客户资料 || undefined} data-recorded-only={市场槽 || undefined}>
          {企业版 ? 一格("号码", "联系方式", (
            <Space.Compact className="cr-full">
              <Select
                className="cr-type"
                aria-label="号码类型"
                placeholder="号码类型"
                disabled={领中 || 槽忙}
                status={红("号码类型")}
                value={d.号码类型}
                options={向导能选类型.map((t) => ({ value: t, label: 号码类型叫法(t) }))}
                onChange={(v) => {
                  改("号码类型", v);
                  set企查(null); set已查(null);
                  set领成话("");
                  // 换了类型：号码已经填了就照新类型再查一次
                  if (d.phone.trim()) void 查号({ ...d, 号码类型: v });
                }}
              />
              <QuickInput
                value={d.phone}
                onChange={(号) => {
                  改("phone", 号);
                  // 号码清空：带进联系人那几格、人没动过的一起清，不然只剩名字也存不成草稿
                  if (!号.trim()) { 改("联系人", 带进联系人(d.联系人, d.带过, "", "").改); 静改((o) => ({ ...o, 带过: {} })); }
                  set企查(null); set已查(null); // 改回同一个号也要重查，结论上面已经清了
                  set领成话("");
                }}
              >{(快) => <Input {...快} aria-label="号码" disabled={领中 || 槽忙} status={红("号码")} placeholder="离开输入框自动查重"
                onBlur={() => { if (d.phone.trim()) { if (!号查过) void 查号(); } else if (d.客户.name.trim() && !名对上 && !老客户) void 查名(); }}
                onPressEnter={(e) => 真回车(e) && void 查号()}
              />}</QuickInput>
            </Space.Compact>
          ), true, true) : 一格("号码", `${b.customer}电话`, (
            <QuickInput value={d.phone} onChange={(号) => { 改("phone", 号); set撞(null); }}>{(快) => <Input
              {...快}
              aria-label={`${b.customer}电话`}
              status={红("号码")}
              placeholder="离开输入框自动查重"
              onBlur={() => { if (d.phone.trim() && !号查过) void 查号(); }}
              onPressEnter={(e) => 真回车(e) && void 查号()}
            />}</QuickInput>
          ), true, true)}
          {企业版 && 更多号码格}
          {企业版 && 态.判定话 && !换.带人 && (
            <div className="cr-wide">
              <NumberVerdict 色={态.色} 话={恢复话 && 恢复话.查 === 企查 ? 去符号(恢复话.话) : 态.判定话} testid={领成话 ? "dedupe-claim-done" : undefined}
                下方={几位 ? <><我名下几位 们={几位} 共={几位.length} 记到={(c) => { set号认老(c.客户id); 记到我名下(c); }} />{企查?.ok && 企查.挂靠 && <AttachEntry key={企查.挂靠.撞号id ?? 企查.值} 露出={企查.挂靠} 不给打开 取材料={取录入材料} 选了不是={记放行} />}</> : 企查?.ok && 号查过 && !领成话 && (企查.挂靠 || 企查.可协同) ? <>
                  {(企查.状态 === "重复" || 企查.状态 === "我的通讯录已有") && 企查.挂靠 && <AttachEntry key={企查.挂靠.撞号id ?? 企查.值} 露出={企查.挂靠} 不给打开 取材料={取录入材料} 材料必填 选了不是={记放行} />}
                  {企查.可协同 && <SameNumberEntry 类型={d.号码类型} 值={企查.值} 渠道们={企业?.渠道们 ?? []} 默认渠道={d.客户.渠道 || null} 情况={企查.协同} />}
                </> : null}>
                {企查?.ok && 号查过 && !领成话 && !几位 ? <>
                  <撞号键们 查={企查} users={users} 类型={d.号码类型 ?? ""} 捞回了={set企查} 恢复了={(查, 提示, 已不在) => { set企查(查 as typeof 企查); set恢复话(已不在 && 提示 ? { 查, 话: 提示 } : null); }} />
                  {态.槽 === "销售领取" && 企查.销售可领 && <PoolClaimSales key={企查.销售可领} ref={槽} 客户={{ id: 企查.销售可领, name: 企查.撞?.name ?? "" }} 类型={d.号码类型 ?? ""} 值={企查.值} 要存={要存}
                    缺={() => { const 缺 = 差们.filter((x) => 带项目 || x.格 !== "业务线"); if (缺.length) { set显错(true); 滚到(缺[0].格); } return !!缺.length; }} 存={(客) => 给老客户建(客, undefined, true)} 忙={(v) => { set交中(v); set领中(v); }}
                    走开={async (话) => { const 去 = `/customers/${encodeURIComponent(企查.销售可领!)}`; 收稿(); set建好了(true); await 读完再走(话, false, () => { 弹窗?.关(); 去页.push(去); }); }} />}
                  {市场槽 && <PoolClaimMarket key={企查.值} ref={槽} 查={企查} 类型={d.号码类型 ?? ""} 渠道={d.客户.渠道 || null} 触点={d.客户.触点 || null} 附件们={附件们} 办了={市场办了} 算没记={(记) => 没记的(d, 起稿, 记, 附件们.length, b.customer)}
                    沟通={{ type: d.跟进.type, method: 对得上的方式(d.跟进.type, d.跟进.method), content: d.跟进.content, occurredAt: d.跟进.occurredAt }} 联系人名={d.联系人.name} 下面={槽下} 忙={市场槽忙} 报缺={set市场缺} 报复制={set市场复制} />}
                </> : null}
              </NumberVerdict>
              {市场槽 && 企查?.ok && 号查过 && <div className="cr-under" ref={set槽下} />}
            </div>
          )}
          {!企业版 && 号查过 && (
            <div className="cr-wide">
              {撞 ? (
                <Alert
                  type="error"
                  showIcon
                  title={`已有${b.customer}用这个号码，不能重复建档`}
                  description={
                    撞.别线公海 ? (
                      <span>{b.customer}「{撞.name}」在{撞.别线公海}公海</span>
                    ) : 撞.id ? (
                      <span>
                        <Link href={`/customers/${撞.id}`}>{撞.name}<LinkPending /></Link>
                        {撞.school ? ` · ${撞.school}` : ""} · 在 {撞.salesOwnerName} 名下。{撞.负责人已离职找 ? `负责人已离职，请联系 ${撞.负责人已离职找}` : `要给这位${b.customer}开新项目，请找 ${撞.salesOwnerName} 或老板`}
                      </span>
                    ) : (
                      <span>{撞.负责人已离职找
                        ? `${撞.salesOwnerName}（已离职）名下已经有这个号码${撞.name ? `（${撞.name}）` : ""}；负责人已离职，请联系 ${撞.负责人已离职找}`
                        : `同事 ${撞.salesOwnerName} 名下已经有这个号码${撞.name ? `（${撞.name}）` : ""}；要接手请找 ${撞.salesOwnerName} 或老板`}</span>
                    )
                  }
                />
              ) : <div className="cr-note" role="status">没人录过这个号码</div>}
            </div>
          )}
          {一格("客户名", `${b.customer}名称`, 领槽 === "销售领取" ? <Input aria-label={`${b.customer}名称`} readOnly value={(企查?.ok && 企查.撞?.name) || ""} /> : 能挑老客户 ? (
            <QuickInput value={d.客户.name} 不收={(v) => v.startsWith("old:") || v === "new"} onChange={(v) => 改("客户", { name: v })}>{(快) => <AutoComplete
              {...快}
              className="cr-full"
              status={红("客户名") ?? (名拦 ? "error" : undefined)}
              options={搜词 ? [
                ...候选.map((c) => ({ value: `old:${c.id}`, label: <span className="cr-pick"><Tag color="green">已有{b.customer}</Tag>{c.name}{c.附注 ? ` · ${c.附注}` : ""}</span> })),
                { value: "new", label: <span className="cr-pick">＋ 新{b.customer}「{搜词}」</span> },
              ] : []}
              onSelect={(v: string) => { if (v.startsWith("old:")) 挑老(v.slice(4)); }}
              onBlur={() => { const 名 = d.客户.name.trim(); if (名 && !名对上) void 查名(名); }}
            >
              <Input aria-label={`${b.customer}名称`} placeholder={企业版 ? `${名称框提示}；已有的直接搜到` : "公司或个人；已有的直接搜到"} />
            </AutoComplete>}</QuickInput>
          ) : (
            <QuickInput value={d.客户.name} onChange={(v) => 改("客户", { name: v })}>{(快) => <Input
              {...快}
              aria-label={`${b.customer}名称`}
              status={红("客户名") ?? (名拦 ? "error" : undefined)}
              placeholder={企业版 ? 名称框提示 : "公司或个人"}
              onBlur={() => { const 名 = d.客户.name.trim(); if (企业版 && 名 && !名对上) void 查名(名); }}
            />}</QuickInput>
          ), true, true, 企业版 && 领槽 !== "销售领取" ? <>
            {企业版 && <span className="cr-hint" data-testid="name-unit-hint">{客户名写单位话}</span>}{!老客户 && (!d.客户.name.trim() || 是占位值(d.客户.name)) && <Button type="link" size="small" className="cr-unknown" data-testid="wizard-name-unknown" onClick={() => 改("客户", { name: 待补全名(d.客户.地址) })}>暂时不知道</Button>}
            {企业版 && 名对上 && !名查?.撞 && !错("客户名")
            // 灰字（PR-7 摘来）：没填 → 列表上怎么显示；像人名 → 提醒写单位名称，都不拦（P-抬头-13 / 16）
            ? 全称像人名(d.客户.name)
              ? <span className="fullname-hint" data-testid="fullname-hint" title={`没有同名${b.customer}；${像人名提示}`}><span className="cr-ok">没有同名{b.customer}</span>；{像人名提示}</span>
              : <span className="cr-ok">没有同名{b.customer}</span>
            : 企业版 && !错("客户名") && 全称提示(d.客户.name, true) ? <span className="fullname-hint" data-testid="fullname-hint" title={全称提示(d.客户.name, true) ?? undefined}>{全称提示(d.客户.name, true)}</span> : null}
          </> : undefined, true)}
          {领槽 !== "销售领取" && 名拦 && 名查 && 名查.撞 && (
            <Alert
              data-testid="wizard-name-dupe"
              type="error"
              showIcon
              className="cr-wide cr-wrap"
              title={名查.提示}
              description={"我名下" in 名查.撞 ? <div className="cr-gap">{能挑老客户 && 撞我?.同名们 ? <我名下几位 {...撞我.同名们} 记到={记到我名下} /> : <我名下入口 客户id={名查.撞.我名下.客户id} 记到={能挑老客户 ? () => 记到我名下(撞我!) : undefined} />}</div> : "公海同名" in 名查.撞 ? <PoolSameNameEntry key={名查.名} 结论={名查.撞.公海同名} 名={名查.名} 公司={d.客户.school.trim()} 渠道={d.客户.渠道 || null} 触点={d.客户.触点 || null} 附件们={附件们} /> : <AttachEntry key={名查.撞.撞.撞号id ?? 名查.名} 露出={名查.撞.撞} 取材料={取录入材料} 材料必填 选了不是={记放行} />}
            />
          )}
          {一格("联系人", "联系人姓名", <Input aria-label="联系人姓名" status={红("联系人")} value={d.联系人.name} onChange={(e) => 改("联系人", { name: e.target.value })} />, !企业)}
          {一格(null, "联系人电话", <Input aria-label="联系人电话" value={d.联系人.phone} onChange={(e) => 改("联系人", { phone: e.target.value })} />)}
          {!企业 && 一格(null, "职位", <Input aria-label="职位" value={d.联系人.position} onChange={(e) => 改("联系人", { position: e.target.value })} />)}
          {!企业 && 一格(null, "邮箱", <Input aria-label="邮箱" value={d.联系人.email} onChange={(e) => 改("联系人", { email: e.target.value })} />)}
          {!企业 && 一格(null, "微信", <Input aria-label="微信" value={d.联系人.wechat} onChange={(e) => 改("联系人", { wechat: e.target.value })} />)}
          {/* P16：先选渠道名称再选具体来源（一个级联到底），也能直接打字搜全称。渠道和触点至少一个（P-渠道-08） */}
          {企业 && 一格("来源", "渠道", (
            <QuickPopup 手机={手机}><ChannelPicker
              aria-label="渠道"
              层级="两级"
              channels={企业.渠道们}
              value={d.客户.渠道 || null}
              allowClear={!!d.客户.触点}
              placeholder="这条线索从哪个渠道、哪个来源来"
              onChange={(v) => 改("客户", { 渠道: v ?? undefined })}
            /></QuickPopup>
          ), !d.客户.触点)}
          {/* 渠道触点（P-渠道-08，和客户表单同一格）：公司资源 / 客户介绍来的主渠道留空、选这里；选了触点就不卡渠道 */}
          {企业 && 一格(null, "渠道触点", (
            <Select
              aria-label="渠道触点"
              className="cr-full"
              allowClear
              placeholder="公司资源 / 客户介绍"
              value={d.客户.触点 || undefined}
              options={渠道触点们.map((x) => ({ value: x, label: x }))}
              onChange={(v?: string) => 改("客户", { 触点: v || undefined, ...(v === 客户介绍触点 ? {} : { 介绍人: undefined }) })}
            />
          ))}
          {/* 介绍人客户（P-渠道-09）：只在触点 = 客户介绍时出现，挂一个已有客户 */}
          {企业 && d.客户.触点 === 客户介绍触点 && 一格(null, `介绍人${b.customer}`, (
            <ReferrerPicker value={d.客户.介绍人} 叫法={b.customer} onChange={(v) => 改("客户", { 介绍人: v })} />
          ))}
          {/* 客户地址三格（审核 11-18 P1-2，照新建客户页）：国家地区、省、市 */}
          {企业 && <WizardCustomerAddress 常用国家={企业.常用?.国家} value={d.客户.地址} onChange={(v) => 改("客户", { 地址: v })} />}
          {!带项目 && 业务线格}
          {只建分配格}
          {!带项目 && 判定格节点}
          {/* 客户负责人默认自己、可改（P-界面-33）；企业版普通销售只能是自己，不摆。市场成员摆了项目分配方式的：只在指定分配时选（选的就是客户负责人） */}
          {摆客户负责人(d, 带项目, 企业) && (只建摆 || !独自一人(users, d.客户负责人)) && 一格("客户负责人", `${b.customer}负责人`, (
            <Select aria-label={`${b.customer}负责人`} className="cr-full" status={红("客户负责人")} value={d.客户负责人 === "" ? undefined : d.客户负责人 ?? 我?.id} placeholder={`选${b.customer}负责人`} options={(只建摆 && 只建方式 === 0 ? 指定选项(负责人选项, 方向可指定(企业?.可指定, 企业?.指定候选表, 客户同线.线), 我?.id, d.客户负责人, 方向可指定(企业?.暂停可指定, 企业?.暂停候选表, 客户同线.线)) : 负责人选项).filter((o) => 客户同线.能选(o.value))} onChange={(v) => 改("客户负责人", v)} showSearch optionFilterProp="label" />
          ), 只建摆, false, 客户同线.话 ? <span className="cr-warn" data-testid="wizard-owner-cleared">{客户同线.话}</span> : 只建摆 ? `${b.customer}和自动建的潜客培育项目一起给对方` : undefined)}
          {!企业 && 一格(null, b.fields.school, <Input aria-label={b.fields.school} value={d.客户.school} onChange={(e) => 改("客户", { school: e.target.value })} />)}
          {!企业 && 一格(null, "备注", <QuickInput value={d.客户.remark} onChange={(v) => 改("客户", { remark: v })}>{(快) => <Input.TextArea {...快} aria-label={`${b.customer}备注`} rows={2} />}</QuickInput>, false, true)}
        </div>}
      </section>

      <ReceiveOffNotice 负责人={提前拦负责人} />
      <section className="cr-sec" aria-label="项目" data-recorded-only={市场槽 || undefined}>
        <div className="cr-sec-head">
          <b>项目</b>
          <Switch size="small" aria-label="有项目" checked={带项目} disabled={锁 || !!老客户} onChange={(v) => set带项目(v)} />
          <span className="cr-hint">{认出的 && 只记现有 ? "这次只记沟通，不新开项目" : 老客户 ? `给已有${b.customer}新增项目` : 锁 ? "新线索建好就是一个线索阶段的项目" : 带项目 ? "下面填项目信息；关掉就不建项目" : "有项目就打开"}</span>
        </div>
        {/* 项目开关关着也摆「指定回复时间」（11-18 员工反馈）：字段挂在项目上，填了就打开「有项目」（先有项目的规矩不变）；分配时间照旧只在项目里、选了指定 / 自动分配才有 */}
        {带项目 && (
          <div className="cr-grid cr-rise">
            {一格("项目名", "项目名称", <Input aria-label="项目名称" status={红("项目名")} value={d.项目.name} maxLength={项目名上限} showCount onChange={(e) => 改("项目", { name: e.target.value })} />, true)}
            {/* 项目来源（迁移 077）：默认带客户的渠道；老客户这一单从别的渠道来就在这改。清掉 = 回到跟客户。
                挑了老客户也摆（P-删-03「建时可选」，审核 11-18 P1-1），客户的渠道取 新项目分配数据 的 客户渠道 */}
            {企业 && 一格(null, "项目渠道", (
              <QuickPopup 手机={手机}><ChannelPicker
                aria-label="项目渠道"
                层级="两级"
                channels={企业.渠道们}
                value={d.项目.渠道 || 客户渠道 || null}
                allowClear={!!d.项目.渠道 && d.项目.渠道 !== 客户渠道}
                placeholder="这个项目从哪个渠道来"
                onChange={(v) => 改("项目", { 渠道: v === 客户渠道 ? null : v })}
              /></QuickPopup>
            ), false, false, d.项目.渠道 && d.项目.渠道 !== 客户渠道 ? "和客户的渠道不同：渠道统计里这个项目算在这里" : 客户渠道 ? "默认跟客户的渠道" : 老客户 ? "客户没有来源渠道：项目来源可以空着" : "客户只选了渠道触点：项目来源可以空着")}
            {企业 && 企业.分配方式们.length > 0 && 一格("分配方式", "分配方式", (
              <Select
                className="cr-full"
                aria-label="分配方式"
                status={红("分配方式")}
                value={市场判定要交 ? 判显值(d.市场判定, d.项目.分配方式) : d.项目.分配方式}
                placeholder="选分配方式"
                options={市场判定要交
                  ? 市场分配选项(企业.分配方式们).map((o) => ({ ...o, ...(老的?.只自己 && o.value !== 3 && o.value !== 4 && o.value !== "终止" ? { disabled: true } : {}) }))
                  : 企业.分配方式们.map((x) => ({ value: x.i, label: x.名, ...(老的?.只自己 && x.i !== 3 && x.i !== 4 ? { disabled: true } : {}) }))}
                onChange={(v: number | "终止") => (市场判定要交 ? 选市场分配(v) : 改("项目", { 分配方式: v as number }))}
              />
            ), true, false, 老的?.只自己 ? `${老的.只自己}：只剩「个人自持」「暂不分配」` : d.项目.分配方式 !== undefined && !自动分出去 ? (区域定线中(d, 带项目, 企业) ? 区域分配说明 : 市场判定要交 && d.市场判定?.去向 === "终止" ? undefined : 分配说明[d.项目.分配方式] || undefined) : undefined)}
            {带项目 && 判定格节点}
            {(企业 ? 要选负责人(d, 企业) : !独自一人(users, d.项目.ownerId)) && 一格("负责人", "项目负责人", (
              <Select className="cr-full" aria-label="项目负责人" status={红("负责人")} value={d.项目.ownerId || undefined} placeholder="选项目负责人" options={(企业 && d.项目.分配方式 === 0 ? 指定选项(负责人选项, 方向可指定(企业.可指定, 企业.指定候选表, d.项目.业务线), 我?.id, d.项目.ownerId, 方向可指定(企业.暂停可指定, 企业.暂停候选表, d.项目.业务线)) : 负责人选项).filter((o) => 项目同线.能选(o.value))} onChange={(v) => 改("项目", { ownerId: v })} showSearch optionFilterProp="label" />
            ), !!企业, false, 项目同线.话 ? <span className="cr-warn" data-testid="wizard-owner-cleared">{项目同线.话}</span> : undefined)}
            {/* 指定分配时间（11-17 PR3）：指定分配、自动分配才有；选了指定时间 = 到点前留在新线索待分配，到点后台分 */}
            {企业 && (d.项目.分配方式 === 0 || d.项目.分配方式 === 1) && 一格("分配时间", "分配时间", (
              <ScheduleAssignInput status={红("分配时间")} value={d.项目.定时分配 ?? null} onChange={(v) => 改("项目", { 定时分配: v })} />
            ), false, false, typeof d.项目.定时分配 === "string" ? "按北京时间，最远 30 天；到点前留在新线索待分配" : undefined)}
            {联系人们.length > 0 && 一格(null, "联系人", (
              <Select className="cr-full" aria-label="联系人" value={联系人Id} options={联系人们.map((c) => ({ value: c.id, label: c.isPrimary ? `${c.name}（主要）` : c.name }))} onChange={(v) => set联系人Id(v)} />
            ), false, false, "首条沟通记在这位联系人上")}
            {自动分出去 && <Alert type="warning" showIcon className="cr-wide" data-testid="wizard-auto-warn" title={销售自动分后果} />}
            {业务线格}
            {/* 项目所在地（11-02，选填）：项目自己的，不是客户地址；填了按所在地建议业务线（没手动选过就预填，人确认） */}
            {企业 && 一格(null, "项目所在地", (
              <AddressInput
                value={d.项目.所在地 ?? 空地址}
                onChange={(a) => {
                  const 预填 = 所在地预填(建议业务线(a), d.项目.业务线, !!d.项目.业务线手选);
                  改("项目", { 所在地: { ...a, location: d.项目.所在地?.location ?? null }, ...(预填 ? { 业务线: 预填 } : {}) });
                }}
              />
            ), false, true)}
            {企业 && 一格(null, "详细地址", (
              <Input
                aria-label="详细地址"
                placeholder={详细地址提示}
                maxLength={详细地址上限}
                value={d.项目.所在地?.location ?? ""}
                onChange={(e) => 改("项目", { 所在地: { ...(d.项目.所在地 ?? 空地址), location: e.target.value } })}
              />
            ), false, true)}
            {/* 指定回复时间（11-17，选填）：客户要求联系的时间点 / 时间段，按北京时间；只填开始 = 那个时间前后，只填结束 = 那之前 */}
            {回复格}
            {回复警 && <Alert type="warning" showIcon className="cr-wide" data-testid="wizard-reply-warn" title={回复警} />}
            {分配警 && <Alert type="warning" showIcon className="cr-wide" data-testid="wizard-schedule-warn" title={分配警} />}
            {!企业 && 一格(null, "金额", (
              <Space.Compact className="cr-full">
                <Select className="cr-cur" aria-label="币种" value={d.项目.currency} options={币种选项()} onChange={(v) => 改("项目", { currency: v })} showSearch optionFilterProp="label" />
                <InputNumber<number> className="cr-full" aria-label="金额" min={0} value={d.项目.amount} formatter={金额格式} onChange={(v) => 改("项目", { amount: v })} />
              </Space.Compact>
            ))}
            {!企业 && 一格(null, "项目备注", <QuickInput value={d.项目.remark} onChange={(v) => 改("项目", { remark: v })}>{(快) => <Input.TextArea {...快} aria-label="项目备注" rows={2} maxLength={备注上限} />}</QuickInput>, false, true)}
          </div>
        )}
      </section>

      <section className="cr-sec" aria-label="首条沟通" data-recorded-only={市场槽 || undefined}>
        <div className="cr-sec-head">
          <b>{认出的 && 只记现有 ? "这次沟通" : "首条沟通"}</b>
          {/* 团队版（用户 11-15「没有开项目，就只能算客户沟通」）；企业版沟通必须挂项目（11-17）：记在新客户自带的潜客培育项目上（M-公海-14） */}
          {!带项目 && !市场槽 && !(认出的 && 只记现有) && <span className="cr-hint" data-testid="wizard-follow-where">{企业 ? `没开项目，记在自动建的「${显示节点名("潜客培育", 后售中, 企业版字典)}」项目上` : `没开项目，记成${b.customer}沟通`}</span>}
        </div>
        <div className="cr-grid">
          {一格(null, "沟通方式", (
            <FollowMethodSelect 没存上={老客户 ? { 话: 交错, customerId: 老客户.id } : { 话: 交错, 补法: 领槽 === "市场领取" ? 领给别人补号话 : 市场槽 ? 重复咨询补号话 : "在联系人那里填" }} style={满宽} aria-label="沟通方式" type={d.跟进.type} method={d.跟进.method} 类型们={能选类型} onChange={(v) => { 人改了方式(); 改("跟进", v); }} />
          ), true)}
          {一格(null, "时间", (
            <DatePicker
              showTime={{ format: "HH:mm" }}
              format={时间格式}
              allowClear={false}
              className="cr-full"
              aria-label="沟通时间"
              value={dayjs(d.跟进.occurredAt, 时间格式)}
              disabledDate={(x) => x.isAfter(dayjs(), "day")}
              onChange={(v) => v && 改("跟进", { occurredAt: v.format(时间格式) })}
            />
          ), true)}
          {一格("内容", "沟通内容", <><QuickInput value={d.跟进.content} onChange={(v) => 改("跟进", { content: v })}>{(快) => <Input.TextArea {...快} aria-label="沟通内容" status={红("内容")} rows={3} placeholder="这次聊了什么" />}</QuickInput>{!红("内容") && <FollowMeaningLine 内容={d.跟进.content} 类型={d.跟进.type} 判定={判定} 没联系上={接.顺.勾} 附件={附件of(附件们)} 复制={市场复制} 只提示 说结果 />}</>, true, true)}
          {企业 && 带项目 && 一格("节点", "当前进程", (
            <Select className="cr-full" aria-label="当前进程" status={红("节点")} value={d.跟进.节点} options={企业.节点们.slice(0, 企业.节点们.indexOf(有效线索节点) + 1 || undefined).map((n) => ({ value: n, label: 显示节点名(n, 后售中, 企业版字典) }))} onChange={(v) => 改("跟进", { 节点: v })} />
          ), true, false, `项目建在这一步，最多到「${有效线索节点}」`)}
          {能填下一步 && 一格("下一步时间", "下一步时间", (
            <>
              <DatePicker
                className="cr-full"
                aria-label="下一步时间"
                {...下一步选择器属性()}
                status={红("下一步时间")}
                value={d.跟进.下一步时间 ? dayjs(选择器取值(d.跟进.下一步时间)) : null}
                disabledDate={(x) => x.isBefore(dayjs(), "day")}
                onChange={(v) => 改("跟进", { 下一步时间: v ? v.format("YYYY-MM-DD HH:mm") : null })}
                placeholder="选日期和时间"
              />
              <span className="cr-chips"><QuickDays 选中={(天) => d.跟进.下一步时间 === 几天后(天)} 点={(天) => 改("跟进", { 下一步时间: 几天后(天) })} /></span>
            </>
          ), 带项目 && 下一步必填, false, 认出的 && 只记现有 ? "记成这个项目的下一步" : !带项目 ? (企业 ? `记成「潜客培育」项目的下一步` : `记成${b.customer}的一条跟进计划`) : 下一步必填 ? "到期只提醒，不会因此回收；在当前这步停满规定天数没跟进，项目才回公海" : undefined)}
          {企业 && 能填下一步 && 一格("下一步计划", "下一步计划", (
            <Input
              aria-label="下一步计划"
              data-testid="wizard-next-step"
              status={红("下一步计划")}
              maxLength={下一步文字上限}
              placeholder="下一步打算做什么，例如：发报价单"
              value={d.跟进.下一步 ?? ""}
              onChange={(e) => 改("跟进", { 下一步: e.target.value })}
            />
          ), 带项目 && 下一步必填)}
          {!带项目 && !市场槽 && 回复格}
          {/*
            截图 / 附件（11-18，选填）：和记沟通框同一个挑选块（选文件、Ctrl/⌘V 粘贴截图，类型、大小照沟通附件）；建好凭票挂到这条首条沟通上。
            不用 一格 的 <label>：点文件名会把文件选择框也点开。没开项目（只建客户）：首条沟通挂在潜客培育项目上，附件挂同一条沟通
          */}
          {企业 && !(市场槽 && 态.槽 !== "市场领取") && (
            <div className="cr-field cr-wide" data-testid="wizard-attachments">
              <span className="cr-label">截图 / 附件</span>
              <选沟通附件 文件们={附件们} on改={set附件们} disabled={领中 || 槽忙} />{接.顺.须知 && <NoReachField 顺={接.顺} />}
              <span className="cr-note">选填，截图、录音都行；建好后挂在这条首条沟通上，也可以直接粘贴截图</span>
            </div>
          )}
        </div>
      </section>

      <WizardMore 收={企业版 && 手机} 缺={差们.map((x) => x.格)} />{交错 && !是缺手机号(交错) && <div ref={交错条} role="alert" className="csq-err">{交错}{已建好 && <> <Link href={已建好.customerId ? `/customers/${encodeURIComponent(已建好.customerId)}?project=${encodeURIComponent(已建好.projectId)}` : `/projects/${encodeURIComponent(已建好.projectId)}`} target="_blank">打开它<LinkPending /></Link> <Button size="small" disabled={交中} onClick={() => { set交错(""); 换提交号(dRef, 静改); void 点建好(); }}>这是另一条，照新的存</Button></>}</div>}
      {问.缺 && (老客户 ?? 领客) && <FollowContactAsk 问={问} customerId={(老客户 ?? 领客)!.id} content="" disabled={交中} onPick={(id) => { set联系人Id(id); return 给老客户建((老客户 ?? 领客)!, { 联系人Id: id }, !老客户); }} onNoted={() => {}} 建时记进程={() => 给老客户建((老客户 ?? 领客)!, { 记进程: true }, !老客户)} />}
      {交错 && 交错挂靠 && <AttachEntry key={交错挂靠.撞号id ?? "attach"} 露出={交错挂靠} 取材料={取录入材料} 材料必填 选了不是={记放行} />}
      {建后话 && <div role="status" className="pj-wiz-after" data-warn={建后话.警 || undefined}>{建后话.话}</div>}
      <div className="cr-foot" data-long={键字.length > 4 || undefined}>
        <span className="cr-saved" aria-live="polite">{已存 && !建好了 ? <><CheckOutlined aria-hidden /> 已存草稿</> : ""}</span>
        <span className="cr-sp" />
        {(未完 || (手机 && !建好了 && !领槽 && !认出的 && 差们.length > 0)) && <span className="cr-miss" role="status"><button type="button" className="cr-miss-go" onClick={() => { set显错(true); 滚到(差们[0].格); }}>还差 {差们.length} 项</button></span>}
        <Button onClick={离开} disabled={交中 || 建好了 || !!知道了}>{弹窗 ? "取消" : "存草稿离开"}</Button>
        {知道了 ? (
          <Button type="primary" autoFocus onClick={知道了}>{知道了字}</Button>
        ) : (
          <WhyOff why={建不了} placement="topRight">
            <Button type="primary" disabled={!!建不了} loading={交中 && !建好了} icon={建好了 ? <CheckOutlined /> : undefined} onPointerDown={() => { 按下的字.current = 键字; }} onClick={(e) => void 点建好(e.detail)}>
              {建好了 ? "已保存" : 键字}
            </Button>
          </WhyOff>
        )}
      </div>
    </div></ConfigProvider></打字把手.Provider>
  );
}

