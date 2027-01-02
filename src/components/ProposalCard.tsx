"use client";

import { 去价链 } from "@/packs/price-cards"; import { 提醒未计入 } from "@/components/NotCountedTag";
import ReceiveOffNotice from "@/components/ReceiveOffNotice"; import AttachEntry from "@/components/project/AttachEntry";
import type { 撞号露出 } from "@/lib/enterprise/dupe-ledger";
import { 下一步选择器属性 } from "@/lib/project-core/next-step-picker";
import { 选择器取值 } from "@/lib/project-core/next-step-time";
import DatePicker, { PastDatePicker } from "@/components/BusinessDatePicker";
import OptionInput from "@/components/OptionInput";
import Shortcut from "./Shortcut"; import AssignReplyHint from "./AssignReplyHint";
import { 判定格们 } from "@/components/MarketJudgeFields";
import { 判定还差短, 判显值, 市场分配选项, 选分配后, type 判定稿 } from "@/lib/enterprise/market-judge-ui";
import type { 项去向 } from "@/lib/project/profile-receipts";
import AmountTextInput from "@/components/AmountTextInput";
import { useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import { ConfigProvider, Select, Input, Checkbox, Button, Space } from "antd";
import PlanProjectPick from "@/components/PlanProjectPick"; import PlanRescheduleLine, { 换改期卡面, 没记下话 } from "@/components/PlanRescheduleLine";
import { 终止确认话 } from "@/lib/biz-core/market-judge-core";
import { 全称提示, 名称框提示 } from "@/lib/enterprise/fullname-hint";
import { 问单位名再存 } from "@/components/unit-name-confirm";
import { 问同款回款再记, 没记话 } from "@/components/pay-dup-confirm";
import { CheckOutlined, CloseOutlined, RightOutlined } from "@/components/icons";
import { motion } from "motion/react";
import ProposalCandidates, { 可换人的卡, 取候选超时毫秒 } from "@/components/ProposalCandidates";
import { useSwapStore, useProjectFetch, type 同换 } from "@/components/swap-store";
import { 备注还差 } from "@/lib/agent/swap-remark";
import { 卡可确认, 在换, 写给谁, 草稿对得上, 项目提示 } from "@/lib/swap-state";
import { 请画像建议 } from "@/lib/profile-suggest-event"; import { useUndoEcho, 报画像退回 } from "@/components/profile-undo-event";
import ChatSeenAsk, { useChatSeen } from "@/components/ChatSeenAsk";
import { 记AI卡忽略 } from "@/lib/enterprise/ai-card-ignore-action";
import { 系统补格 } from "@/lib/biz-core/ai-card-filled";
import { applyProposal, undoProposal, 记AI有用 } from "@/actions/ai-apply"; import type { 撤销凭据, 附件去处 } from "@/lib/agent/apply-result";
import { 有名片原图, 记下刚建的, 忘掉刚建的 } from "@/lib/card-scan/originals";
import { 存名片原图, 存名片原图到沟通, 存对话截图, type 原图没传上 } from "./proposal-attach-upload";
import { describeProposal, missingFields, 只留选中的改动, 可改字段表, 区域去处叫法, 线索卡地址, type Proposal, type 线索待确认格, type 区域去处, 线索号码种类, 线索号码行 } from "@/lib/agent/proposals";
import { 联系方式格, ShotThumb, Field, useViewAs, 找对话框, 删除走申请话 } from "@/components/ProposalCardParts";
import { 认出备注里的号码 } from "@/lib/enterprise/remark-numbers";
import { 线下拉选项, 分配说明, 建议业务线, 认分给 } from "@/lib/biz-core/assign-line";
import { useCreateLineLock } from "./use-line-lock";
import { 默认分配方向, 方向来源说明 } from "@/lib/biz-core/customer-region";
import { 认渠道 } from "@/lib/enterprise/channel-match";
import { 查重提示 } from "@/lib/contact-format"; import FollowCardContact from "./FollowCardContact"; import FollowContactAsk, { useContactAsk } from "./FollowContactAsk"; import { 已记进程话, 卡上附带 } from "@/lib/biz-core/follow-contact-gate-words";
import { 公海查重链接 } from "@/lib/customer-no";
import { useBusiness } from "@/lib/business-client";
import { 币种符号 } from "@/lib/currency";
import { 建议结果, 记下建议结果, 清掉建议结果, 记下回执, 读回执, 记下自动确认, 自动确认过 } from "@/lib/ai-jobs";
import { 记下写入中, 在写入, 订阅写入, 留下没写话, 读没写话 } from "@/lib/ai-card-writing";
import { statusLabel, 签约叫, 外贸精简, type BusinessConfig } from "@/lib/business-config";
import { 跟进类型们, 是待办类型, FOLLOW_METHODS, FOLLOW_STATUSES, DECISION_STATUSES, LEAD_STATUSES } from "@/lib/constants";
import { dayjs } from "@/lib/utils";
import { isCalendarDate } from "@/lib/schedule-date";
import { useMotionTheme } from "@/components/MotionTheme";
import { 指定选项, 方向可指定 } from "@/lib/enterprise/designate-options";
import type { 指定候选表 } from "@/lib/biz-core/assign-direction-pick-core";
import { useSameLineOwner } from "@/components/customer/use-same-line-owner";
import { 企业版字典, 显示节点名 } from "@/lib/project-core/stage-dict";
import { 有效线索节点 } from "@/lib/biz-core/stage-gates";
import { 钟点注 } from "@/lib/agent/plan-clock-note";
import { 是项目卡, 不可撤销, 并进描述, type 项目卡 } from "@/lib/agent/project-proposals";
import { 落印行们 } from "@/lib/agent/seal-lines";
// 回执里的「撤不掉怎么办」说明：只在补画像回执出来后才画，那一串文案不进首页首屏 JS（速度闸门 A，PR #596）
const ProfileUndoHint = dynamic(() => import("@/components/ProfileUndoHint").catch(() => ({ default: () => null })));
import { 画像入口名 } from "@/lib/project-core/profile-entry-name";
import { 判沟通无意义 } from "@/lib/biz-core/tri-state-quota";
import dynamic from "next/dynamic";
import { 新线索来源, 新线索要下一步, 新线索企业, 新线索取数 } from "@/components/new-lead-context";
export { 新线索来源, 新线索要下一步, 新线索企业 }; export type { 新线索企业格 } from "@/lib/biz-core/new-lead-grid";
import DedupeClaimKey from "@/components/customer/DedupeClaimKey";
import SalesClaimKey from "@/components/customer/SalesClaimKey";
import RepeatInquiryKey from "@/components/customer/RepeatInquiryKey";
import RescueKey from "@/components/customer/RescueKey";
import RestoreInvalidKey from "@/components/customer/RestoreInvalidKey";
import { 沟通可选项目, 读同客户上一条 } from "@/actions/follow-pick-actions";
import FollowMeaningLine, { 记下判定, useKnownJudge } from "@/components/FollowMeaningLine"; import NeedPhoneHint from "./NeedPhoneHint"; import { 是缺手机号 } from "@/lib/biz-core/wa-need-phone-text";
import { useSameCustomerCopy } from "@/components/useSameCustomerCopy";
import QuickNurture, { 建好话 } from "@/components/QuickNurture";
import { 沟通没项目话, 请负责人建项目话, 要挂项目的类型 } from "@/lib/project-core/follow-needs-project-text";
import ReplyWindowInput from "@/components/ReplyWindowInput";
import ScheduleAssignInput from "@/components/ScheduleAssignInput";
import { 给人看的错, 认动作错 } from "@/lib/action-error";
import { useFormDraft } from "@/components/FormDraft"; import { 真回车 } from "@/lib/enter-key"; import { useConsequence } from "@/components/ConsequenceDialog";

// 项目类卡的格子（11-01 速度闸门）：AI 面板每一页都在，这块只有项目卡用到，出卡时才去拿，不进每页首屏
const ProjectProposalFields = dynamic(() => import("@/components/ProjectProposalFields").catch(() => ({ default: () => null })), { ssr: false });

/**
 * AI 建议卡：唯一一条让模型的输出进到数据库的路。
 *
 * 六种形态（改状态 / 改档案 / 记跟进 / 排计划 / 新建线索 / 记一笔签约）加项目类几种；老存档里的商机卡只显示成不可用，
 * 共用一套骨架：
 *   抬头一句话说清要改什么 → 字段就地可改 → 确认 / 忽略
 *
 * 它同时是一张表单：模型不知道的字段就留空，人在卡片上补，而不是被要求
 * 回到对话里照格式打一遍字。缺必填项时「确认」是灰的，旁边写明还差什么。
 * 确认之前什么都没发生；确认之后卡片从铅笔（虚线）换成墨水（实线），落一个印，
 * 不再有确认按钮，避免重复点。刚确认的那一次还能撤销（只限记跟进、改状态，见 apply.ts 的 撤销凭据）。
 * 人改过的值不在这里判对错，服务端会用生成时同一套校验再收一遍。
 *
 * **改档案是逐项的**（批 2，照 Codex 在线程里审改动那一套）：一张卡里建议改三个字段，
 * 原来只能整张一起确认——只想要其中一项的人只好整张忽略，再自己去档案页改。
 * 现在每一项各有一个勾，各自写清「现在是什么 → 改成什么」，
 * 底下是「确认选中 N 项」。⌘↵ 等于点它。
 */
/**
 * 记号：「任务 key:卡片 id」。给了就把确认 / 忽略记进任务表（lib/ai-jobs 的 处理过的建议）——
 * 卡片重挂时照它恢复，侧栏也靠它知道还有没有要人确认的。不给就只在这张卡自己身上记。
 */
/** 新建只能落在线索验证及之前（11-05：过了线索验证要看它的必填项，新建时填不了；lib/project/wizard.ts 同口径） */
const 线索节点们 = 企业版字典.节点们.线索.slice(0, 企业版字典.节点们.线索.indexOf(有效线索节点) + 1 || undefined);

/** 推进：写进去时顺带按必填把项目推了一格（apply 回的 推进），落印下面写一行（11-20）；提示：这条不算有效沟通（E-259），同样写一行 */
type 画像回执项 = { 键: string; 名: string; 旧文: string; 新文: string };
/** 补画像回执里每一项的去向：已退回 / 写入后又被人改过（不能退）；没有 = 还在，可以单独退回 */
type 画像项态 = Record<string, 项去向>;
type 落印回执 = { at: string; 撤销?: 撤销凭据; 画像项?: 画像回执项[]; 项态?: 画像项态; /** 「又改过」各项的下一步（键 → 一句，服务端算的） */ 项说明?: Record<string, string>; /** 项目管不了了（转走 / 进公海）：写原因 + 下一步，不出退回按钮 */ 项目指引?: { 状态: string; 下一步: string; 可看?: boolean; 异议id?: string; 待裁定?: boolean }; 项目?: string; 推进?: string; 提示?: string; 没填?: { 话: string; 项目: string }; 直达?: Record<string, string>; /** 服务端回话里的真实结果：「已写入」那行取它，没有才退回 describeProposal（打算做什么） */ 结果话?: string };

/**
 * 卡片报给外面的状态（2026-11-15）：首页那一轮靠它知道还有没有「等你确认」的，
 * 合并确认清单（ProposalBatch）靠它画每一行（还差什么、会有什么后果、写没写进去）。
 */
export type 卡况 = {
  状态: "idle" | "saving" | "done" | "denied";
  能确认: boolean;
  /** 不能确认时那句原因（「还差电话」「一项都没选」） */
  缺: string;
  /** 写进去了、而且还能撤 */
  能撤: boolean;
  /** 确认之后会发生、人要先知道的事（自动分配：分出去自己就看不到了） */
  后果?: string;
  /** 这张卡现在写给哪一位（有重名候选时才有：带编号等区分信息；清单行上显示） */
  客户文?: string;
  /** 没查到有没有重名：清单行上写名字 + 「没核对重名」，不留空 */
  没核对重名?: boolean;
  /** 这张卡现在指的客户 id（同一位客户的卡一起换要比这个） */
  客户id?: string;
  不可撤销: boolean; /** 写进去后服务端回的真实结果（合并清单摘要取它） */ 结果话?: string;
};
/** 合并确认里的计划卡带给服务端的两项：同一客户两张以上才按「近的进下一步」写；沿用同批前面那张写进的项目（T-1364） */
function 批计划选项(批: { 同客多张?: (客户: string) => boolean; 已占项目?: { current: Map<string, string> } }, 客户: string | undefined) {
  if (!客户) return {};
  const 项目 = 批.已占项目?.current.get(客户);
  return { ...(批.同客多张?.(客户) ? { 同批多张: true } : {}), ...(项目 ? { 同批项目: 项目 } : {}) };
}

/** 合并确认清单拿着它逐张确认 / 撤销 / 忽略——走的还是这张卡自己那一套（applyProposal / undoProposal），一行不少 */
export type 卡句柄 = { 提交: () => Promise<boolean | "跳过" | "再看">; 撤销: () => Promise<boolean>; 忽略: () => void };

/** 销售选自动分配：分出去自己就看不到了。原来确认前再弹一次框问，现在把这句写在按钮上（照新建向导的 销售自动分确认 那个意思） */
export const 自动分后果 = "分出去后你将看不到这个项目";
/** 屏上那整句。单张卡 n = 1；合并清单里写「其中 n 项」 */
export const 自动分整句 = (n: number, 清单 = false) => (清单 ? `其中 ${n} 项会自动分出去，你将看不到${n > 1 ? "这些" : "这个"}项目` : "确认后自动分出去，你将看不到这个项目");

/** 老商机卡上那句（和 dashboard/apply.ts 拦下时回的话同一个意思） */
const 商机卡停用话 = "这里商机已并入项目，这张老建议卡不能再确认：请到项目页把项目推到商机阶段";

/** 面板的几格到了就重新挂一次：默认值、草稿都按首页「数据随卡就在」那条路走（T-1380） */
export default function ProposalCard(props: React.ComponentProps<typeof Card>) {
  const 等 = !!useContext(新线索取数) && props.proposal.kind === "add_lead"; return <Card key={等 ? "等" : "到"} {...props} />;
}
function Card({
  proposal,
  记号,
  自动确认,
  报,
  批,
  对话截图,
  忽略时,
}: {
  proposal: Proposal;
  记号?: string;
  /** 首页粘贴直写：服务端认出唯一客户、开关开着时为真。卡片自己点一次确认（走同一个 提交，能确认为假就不点；写成了也能撤销） */
  自动确认?: boolean;
  /**
   * 这一问在对话框里带的截图原件（11-18 员工反馈「录入的时候还是添加不了截图」，lib/card-scan/originals.ts 对话截图）。
   * 企业版新线索卡上摆缩略图和「存成这条线索的附件」（默认勾上），确认建好后凭首条附件票传到新线索的首条沟通上
   */
  对话截图?: File[];
  /** 人点了「忽略」（D2 补画像建议：记下这条沟通不再提醒）；只在这一下触发，重挂时读到旧结果不触发 */
  忽略时?: () => void;
  /** 状态变了就报一声（见 卡况） */
  报?: (id: string, 况: 卡况) => void;
  /** 在合并确认清单里：不画自己的确认 / 忽略按钮，⌘↵ 交给清单；把 卡句柄 交出去 */
  批?: { 交句柄: (id: string, h: 卡句柄 | null) => void; 同换: 同换; /** 这一批里已写进项目下一步的客户（add_plan）：同客户后面的退回写客户计划（T-0563）；随批量组件存在，不在确认时清空；这张卡撤销成功时把它占的客户删掉 */ 已占客户?: { current: Set<string> }; 已占项目?: { current: Map<string, string> }; 同客多张?: (客户: string) => boolean };
}) {
  const { 曲线, 时长 } = useMotionTheme();
  const b = useBusiness();
  const 渠道名们 = useContext(新线索来源);
  const 要下一步 = useContext(新线索要下一步);
  const [问后果, 后果框] = useConsequence(); const 企 = useContext(新线索企业);
  const 取线锁 = useCreateLineLock(!!企); // 1212A-70：别线置灰；市场成员按分配方式（E-1535）
  /* 三个档案字段叫什么、「职位」那一格有哪些选项，跟着业务配置走（通用版 vs 教培预设） */
  const 字段表 = 可改字段表(b);
  const router = useRouter();
  // 企业版新线索卡：默认值和新建向导一致 —— 分配方式按角色默认（只有一种能用就直接选上）、进程默认线索第一步、业务线按国家 / 城市猜
  // 渠道：AI 常只写平台名（「TikTok」），按 apply.ts 落库同一个 认渠道 认出唯一一个就直接预选上；认不出（或对上多个）照原样留给人选
  const [draft, setDraft] = useState<Proposal>(() => {
    if (proposal.kind !== "add_lead" || !渠道名们) return proposal;
    const 认出 = 认渠道(proposal.source, 渠道名们.map((name) => ({ name }))).渠道;
    // 企业版来源只能从渠道里选（11-05 客户：「来源只能采用选项，不能采用填写」）：认不出就空着让人选，不留 AI 原文
    const 预选 = { ...proposal, source: 认出 ? 认出.name : "" };
    if (!企) return 预选;
    const 默认 = 企.默认分配方式;
    const 分 = 默认 !== null && 企.分配方式们.some((x) => x.i === 默认) ? 默认 : 企.分配方式们.length === 1 ? 企.分配方式们[0].i : undefined;
    // 原话说了分给谁（1E）：候选里认出唯一一位、这人能用指定分配，就预选指定分配 + 那一位；人仍点确认。卡回传过的（已有分配方式 / 负责人）不再覆盖
    const 给 = proposal.分配方式 === undefined && !proposal.ownerId ? 认分给(proposal.分给, 企.成员, 企.分配方式们.map((x) => x.i)) : null;
    return {
      ...预选,
      ...企卡号码(proposal),
      ...(给 ? { ownerId: 给.ownerId } : {}),
      分配方式: 给?.分配方式 ?? proposal.分配方式 ?? 分,
      节点: proposal.节点 && 线索节点们.includes(proposal.节点) ? proposal.节点 : 线索节点们[0],
      业务线: proposal.业务线 ?? 建议业务线({ addrCountry: proposal.country, addrCity: proposal.city }) ?? undefined,
    };
  });
  const [初稿] = useState(draft); // 系统补过、人还没动的样子：确认时带回补的几格，出卡留底用（T-1672）
  // 右侧面板的几格晚于卡到（T-1380）：没到之前整张不给改、不读不写草稿，到了由外面那层重新挂，和首页一样
  const 取数话 = useContext(新线索取数); const 等几格 = proposal.kind === "add_lead" ? 取数话 : null;
  const 账 = useSyncExternalStore(订阅写入, () => (记号 && (建议结果(记号) ?? (在写入(记号) ? "saving" : null))) || "idle", () => "idle" as const);
  const [state, set状态] = useState<"idle" | "saving" | "done" | "denied">(账);
  /*
    人在卡上改了没确认的（备注、沟通内容、计划…，含 ProjectProposalFields 那几格）留草稿（复盘第 1 类，25C）：按这张卡分，
    对话还在、刷新 / 发版后卡重新画出来时带回；确认了、忽略了就删。卡上改的都是人的决定，下拉改了也算。
    键用 记号（「任务 key:卡片 id」，带着这一问的编号）：卡片 id 只是「种类-序号-客户」，换一问会撞上，不能单用；没给记号的卡不留
  */
  const 稿 = useFormDraft({
    键: 等几格 || !记号 || state === "done" || state === "denied" ? null : `AI卡:${记号}`,
    值: draft as unknown as Record<string, unknown>,
    带回: (v) => { setDraft((d) => ({ ...d, ...v }) as Proposal); const 客 = (v as { customerId?: string }).customerId; if (客) 发换({ 类: "带回", id: proposal.id, 客户: 客 }); }, // 草稿带回 / 清空都走事件，换人状态跟着
    算填过: (改过) => Object.keys(改过).length > 0,
    紧凑: true,
  });
  const setState = (s: "idle" | "saving" | "done" | "denied") => {
    set状态(s);
    if (s === "denied") { 忽略时?.(); if (proposal.留样 && proposal.卡号) void 记AI卡忽略(proposal.卡号).catch(() => {}); }
    if (s === "done" || s === "denied") 稿.存好了();
    if (记号 && (s === "done" || s === "denied")) 记下建议结果(记号, s);
    if (记号) 记下写入中(记号, s === "saving");
  };
  const [err, setErr] = useState(() => (账 === "idle" && 记号 && 读没写话(记号)) || "");
  const 还挂着 = useRef(true);
  useEffect(() => {
    还挂着.current = true;
    return () => { 还挂着.current = false; };
  }, []);
  /** 只在回收站里撞上的号：错误旁边摆「从回收站捞回」（客户 11-05：只有查重触发时可以捞回） */
  const [回收站号, set回收站号] = useState<{ 类型: string; 值: string } | null>(null);
  /** 市场成员撞上公海里的客户（F-016）：错误旁边摆「领取并记沟通」 */
  const [公海号, set公海号] = useState<{ 类型: string; 值: string } | null>(null);
  const [公海销售号, set公海销售号] = useState<{ 类型: string; 值: string; 客户id: string } | null>(null);
  /** 销售撞上公海里的客户：带搜索词的公海直达链接，防止历史导入默认隐藏后跳公海找不到 */
  const [公海去, set公海去] = useState<string | null>(null);
  // 撞上公海里已标无效的客户（X-137）：有恢复权限的给「恢复有效」
  const [无效号, set无效号] = useState<{ 类型: string; 值: string } | null>(null);
  /** 撞上同事名下的客户、我是市场成员、负责人能接指定分配（重复咨询第一步 · 出口 C）：卡上给「在 X 名下新建线索」 */
  const [同事号, set同事号] = useState<{ 类型: string; 值: string; 负责人名: string; 交销售?: true } | null>(null);
  /** 市场成员撞上客户：这位客户在推的项目个数（含 0，只给个数），错误下面一行；服务端不是市场成员不带 */
  const [在推个数, set在推个数] = useState<number | null>(null);
  // 撞上同事名下客户：露出负责人 + 申请挂靠入口（F-060，P-挂靠-01；和撞号面板同一个 AttachEntry）
  const [挂靠, set挂靠] = useState<撞号露出 | null>(null);
  // 新线索卡的客户名撞上自己名下的客户（12-15 第三批 E 件）：错误下面给「记到这位客户上」，点了带着这位再确认一次（apply.ts 记到已有客户）
  const [我名下客户, set我名下客户] = useState<{ id: string; 名: string } | null>(null);
  // 撞上那次交上去的客户名：卡上客户名一变，按钮就不再算数（否则会拿新名字挂到旧客户上）
  const [撞上客户名, set撞上客户名] = useState<string | null>(null);
  // 记到已有客户时几位联系人认不出来（T-0727）：错误下面就地点一位，或记为项目进程
  const 问 = useContactAsk(); const [记到, set记到] = useState("");
  /**
   * 查重撞上的本机客户名下有订单阶段在途或交付结清的项目（11-25，P-界面-63）：「当前进程」的潜客培育那一项写后售培育（value 照旧潜客培育，存的不变）。
   * 再点确认时不先清（写入中那一下不来回跳字），以服务端这次回的为准。
   * 记的是撞号那次交上去的号码签：人改了号码 / 联系方式（卡上几行、老格、备注里认得出的号）就不再算撞上，下次确认以服务端为准
   */
  const [撞上后售签, set撞上后售签] = useState<string | null>(null);
  /**
   * 确认之后的回执：几点写入、怎么撤、建成的项目（企业版新线索卡，「查看」直接打开它）。
   * 存在任务表里（lib/ai-jobs 的 落印回执），卡片重挂也还在，刷新页面才没
   */
  const [落印, set落印] = useState<落印回执 | null>(() => (记号 ? (读回执(记号) as 落印回执 | undefined) ?? null : null));
  // 别的挂载点把这张卡写完 / 写败了（T-1324）：跟着走
  const [认过账, set认过账] = useState(账);
  if (账 !== 认过账) {
    set认过账(账);
    set状态(账);
    if (账 === "done" && 记号) set落印((读回执(记号) as 落印回执 | undefined) ?? null);
    const 话 = 账 === "idle" && 记号 ? 读没写话(记号) : undefined;
    if (话) setErr(话);
  }
  /** 这一下刚发生：只有刚点的那次落印才「盖下去」、刚撤销的那次才「褪回去」；重挂时都是静止的结果 */
  const [刚, set刚] = useState<"落印" | "撤销" | null>(null);
  const [撤销中, set撤销中] = useState(false);
  const 占着 = useRef<string | null>(null); // 这张卡写进项目下一步时占的客户（撤销成功时还给批量集合）
  /** 点过「有用 / 没用」就收成一句谢谢，只记一次（T-0209） */
  const [反馈, set反馈] = useState<"有用" | "没用" | null>(null);
  const 视图中 = useViewAs(); // 切换视角看别人：回执文字留着，撤销、退回、有用没用都不摆
  /** 撤销没成的原因 / 名片原图没存全：都写在回执那一行下面，不弹顶部提示 */
  const [撤错, set撤错] = useState("");
  const [另说, set另说] = useState(""); // 撤沟通时连带退自动填入的那句，卡褪回「等你确认」后亮着
  const [图错, set图错] = useState("");
  const [原图错, set原图错] = useState<原图没传上 | null>(null);
  const 根 = useRef<HTMLDivElement>(null);
  /** 这一次 提交 是不是自动确认点的（只进审计记录的来源，不参与权限） */
  const 自动提交中 = useRef(false);
  /** 计划卡：这位客户有进行中项目但都不是我负责的（PlanProjectPick 报上来）：确认按钮不可点（T-0563） */
  const [计划被挡, set计划被挡] = useState(false);
  /** 这张卡建出来的联系人 / 线索：撤销时连「刚建的」一起忘掉 */
  const 建出的去处 = useRef<附件去处 | null>(null);
  /** 改档案时逐项勾选。默认全勾上——建议是它提的，人只需要否掉不想要的那几项 */
  const [勾了, set勾了] = useState<number[]>(() => (proposal.kind === "update_customer" ? 能勾的(proposal) : [0]));
  const 逐项 = draft.kind === "update_customer" && draft.changes.length > 1;
  /* 对话里带的截图：只有企业版只用项目的新线索卡收（建成项目才有首条沟通、才签得出首条附件票）；没带图不摆这一块 */
  const 截图们 = proposal.kind === "add_lead" && 渠道名们 && 对话截图?.length ? 对话截图 : null;
  const [存截图, set存截图] = useState(true);
  const 要存截图 = !!截图们 && 存截图;

  /**
   * 记沟通卡（企业版沟通必须挂项目，11-17）：这位客户我能挂沟通的在推项目。undefined = 还在问；null = 不是企业版、不用挂。
   * 几个要人在卡上选（不猜）；一个就挂它（服务端自己挂）；没有就说先建项目、不能确认
   */
  const [项目缓存, set项目缓存] = useState<Record<string, { 项目们: { id: string; name: string }[] | null; 能建: boolean; 没项目话?: string; 建好?: string } | null>>({});
  /* 没项目时我能不能新建项目（跟进能建项目）：能 = 卡上给「去建项目」，不能 = 请负责人先建。换人状态：清单里用清单那份，单张卡自己一份；取项目的在途 / 超时 / 失败都记在里面 */
  const 本库 = useSwapStore(useMemo(() => [{ id: proposal.id, kind: proposal.kind, customerId: proposal.customerId, 写: (记号 && 建议结果(记号)) || undefined }], [proposal.id, proposal.kind, proposal.customerId, 记号]));
  const 库 = 批?.同换 ?? 本库;
  const { 状态: 换状态, 发: 发换, 读: 读换 } = 库;
  const 我换 = 换状态.卡们.find((c) => c.id === proposal.id);
  const 跟进客户 = draft.kind === "add_followup" && state !== "done" && state !== "denied" ? (我换?.现 ?? draft.customerId) : null;
  const 跟进项目们 = 跟进客户 && 跟进客户 in 项目缓存 ? 项目缓存[跟进客户]?.项目们 ?? null : undefined; // undefined = 还在问；null = 不用挂
  const 项目超时 = 跟进客户 !== null && 项目提示(换状态, proposal.id) !== null;
  const 跟进能建项目 = !!(跟进客户 && 项目缓存[跟进客户]?.能建);
  const [项目重试, set项目重试] = useState(0); // 能不能确认全从换人状态算；草稿没跟上状态里的那位也不放行
  const 收项目 = (r: Awaited<ReturnType<typeof 沟通可选项目>> | null, 客: string) => {
    if (r?.ok && "判定" in r) 记下判定(r.判定); // 判定（F-052）：无意义沟通开关和占位词表一起带回来，给内容下面那一行用
    set项目缓存((m) => (!r?.ok && m[客] ? m : { ...m, [客]: r?.ok ? { 项目们: r.项目们, 能建: r.能建项目, 没项目话: r.没项目话 } : null })); // 已经到了的，之后的失败不清掉
  };
  useProjectFetch(跟进客户, 项目重试, proposal.id, 发换, 沟通可选项目, 收项目, 取候选超时毫秒);
  // 换人核对中：换到的那位的项目也在这里取（卡仍写原来那位；到齐才一起换，没到 / 失败就不换）
  const 核对 = 换状态.换?.阶段 === "核对" && 换状态.换.范围.includes(proposal.id) && 我换?.项目 && 我换.项目[换状态.换.目标] !== "到了" ? 换状态.换 : null;
  useProjectFetch(核对 && draft.kind === "add_followup" ? 核对.目标 : null, 核对?.令 ?? 0, proposal.id, 发换, 沟通可选项目, 收项目, 取候选超时毫秒);
  const 要挂项目 = draft.kind === "add_followup" && 要挂项目的类型(draft.type) && Array.isArray(跟进项目们);
  const 跟进没项目 = 要挂项目 && 跟进项目们!.length === 0;
  const 跟进要选 = 要挂项目 && 跟进项目们!.length > 1 && !(draft.kind === "add_followup" && draft.projectId && 跟进项目们!.some((x) => x.id === draft.projectId));
  /**
   * 无意义沟通（F-052，E-259 对齐 F-052）：开关「无意义沟通不能保存」开着（默认开）时，判为无意义（空 / 不足 4 个字）的不能确认，
   * 内容框下 FollowMeaningLine 说「不能保存：不足 4 个字，还差 N 个字」；开关关着照存、只说不算有效沟通。占位词、只有链接照存。
   * 判据同一个 判沟通无意义，服务端 saveFollowUp（沟通无意义挡）再判一遍、以它为准
   */
  const 判定 = useKnownJudge();
  const 能换人 = 可换人的卡(proposal);
  const 候选忙 = !卡可确认(换状态, proposal.id) || (能换人 && 换状态.卡们.find((c) => c.id === proposal.id)?.现 !== draft.customerId);
  const 候选没查到 = 换状态.卡们.find((c) => c.id === proposal.id)?.候选.态 === "没查到";
  // E-843：状态条与固化逐字一致——AI 沟通卡（add_followup）停顿后问服务端「和同客户上一条一字不差吗」（只回布尔）
  const 复制 = useSameCustomerCopy(读同客户上一条, 跟进客户, draft.kind === "add_followup" ? draft.content : null);
  // 首页 AI 项目沟通卡（project_followup）同一套（11-26 班车审查）：开关开着时卡上就拦，不再先能点、服务端再退；量的是交上去的那段（旧卡的卡点描述并进内容）
  const 跟进无意义 = 判定.拦 && (draft.kind === "add_followup" ? 判沟通无意义(draft.content, draft.type, { 占位词: 判定.占位词, 敷衍词: 判定.敷衍词, 门槛: 判定.门槛, 整词已启用: 判定.整词已启用, 短句送AI: 判定.短句送AI }).无意义
    : draft.kind === "project_followup" && 判沟通无意义(并进描述(draft.content, draft.卡点描述), draft.type, { 占位词: 判定.占位词, 敷衍词: 判定.敷衍词, 门槛: 判定.门槛, 整词已启用: 判定.整词已启用, 短句送AI: 判定.短句送AI }).无意义);

  /** 真正要提交的那张卡：逐项时只带勾上的那几项 */
  const 要提交的 = useMemo<Proposal>(() => 只留选中的改动(draft, 勾了), [draft, 勾了]);
  // 模型不知道的字段留空，人在卡片上补齐才能确认
  // 企业版卡上那一格叫「渠道」（术语表），提示里跟着叫；lib 里那句「来源（渠道）」AI 的提示词也在用，不动
  // T-0551：市场成员选「终止」= 线索流失，下一步不必填
  const 终止免下一步 = !!企?.市场判定 && draft.kind === "add_lead" && (draft.市场判定 as 判定稿 | undefined)?.去向 === "终止";
  const missing = missingFields(要提交的, b, 渠道名们 ? { 只用项目: true, 要下一步: 要下一步 && !终止免下一步, ...(企 ? { 企业: { 有分配方式: 企.分配方式们.length > 0, 节点们: 线索节点们, 按区域: !!企.按区域 } } : {}) } : undefined)
    .map((m) => (渠道名们 && m === "来源（渠道）" ? "渠道" : m))
    .concat(跟进没项目 || 跟进要选 ? ["关联项目"] : [], 备注还差(要提交的) ?? []);
  // 写了但无意义（太短 / 只有表情标点）：写「还差有效的沟通内容」——内容框里有字，只说「还差沟通内容」像是没看见（11-26）；真空着的照旧「沟通内容」
  if (跟进无意义 && !missing.includes("沟通内容")) missing.unshift("有效的沟通内容");
  /** 查重用到的号（同 dashboard/apply.ts 建成项目：卡上联系方式几行 + 备注里认出的号）；变了「撞上后售」就作废 */
  const 号码签 = draft.kind === "add_lead" ? JSON.stringify([线索号码行(draft), 认出备注里的号码(draft.remark || "").号们.map((h) => h.键)]) : "";
  const 撞上后售 = 撞上后售签 !== null && 撞上后售签 === 号码签;
  const 停用卡 = draft.kind === "add_opportunity";
  const 撞上我名下 = 我名下客户 && 撞上客户名 !== null && draft.kind === "add_lead" && draft.name === 撞上客户名 ? 我名下客户 : null;
  // 市场判定（E-951）：只有开关开着的市场成员的新线索卡才要判；还差的并进「还差…」一行
  const 判显 = !!企?.市场判定 && draft.kind === "add_lead";
  const 判稿 = draft.kind === "add_lead" ? (draft.市场判定 as 判定稿 | undefined) : undefined;
  // 指定分配：负责人只列所选业务线的人；改了业务线、人对不上就清空（T-0605）
  const 线索稿 = draft.kind === "add_lead" ? draft : null;
  const 同线 = useSameLineOwner({
    要: !!企 && state === "idle" && !!线索稿 && (!企.分配方式们.length || 线索稿.分配方式 === 0), 线: 线索稿?.业务线, 负责人: 线索稿?.ownerId, 我id: 企?.我id, 候选表: 企?.指定候选表,
    清空: () => setDraft((o) => (o.kind === "add_lead" ? { ...o, ownerId: undefined } : o)),
  });
  const 判自指 = 判显 && draft.kind === "add_lead" && draft.分配方式 === 0 && !!企?.我id && draft.ownerId === 企.我id && 企.分配方式们.some((x) => x.i === 3);
  const 判差 = 判显 && draft.kind === "add_lead" ? 判定还差短(判稿, { 分配方式: 判自指 ? 3 : draft.分配方式, 下一步已填: !!draft.下一步?.trim(), 指定给自己: 判自指 }) : null;
  if (判差) missing.push(判差);
  const 不能新建话 = 企?.不能新建 && draft.kind === "add_lead" ? 企.不能新建 : null;
  const 能确认 = state !== "saving" && !等几格 && !停用卡 && !候选忙 && missing.length === 0 && 勾了.length > 0 && !不能新建话 && !(draft.kind === "add_plan" && 计划被挡);

  /* 销售选自动分配：分出去自己就看不到了。原来点确认后再弹一次框问（两次点击才是一次决定），
     现在后果直接写在确认按钮上，点它就是那一个决定 */
  const 后果 = 企?.是销售 && 要提交的.kind === "add_lead" && 要提交的.分配方式 === 1 ? 自动分后果 : undefined;

  const { 记过问, set记过问, 要再记, 定再记 } = useChatSeen(); // 这段聊天记过了（T-1674）

  function confirm() {
    if (!能确认) return;
    void 提交();
  }

  const 记进程中 = (忙: boolean) => set状态((s) => (忙 ? "saving" : s === "saving" ? "idle" : s)); // 卡上记项目进程没回来时，整张卡按「写入中」锁住

  async function 提交(记到客户?: string, 首联?: { 联系人Id?: string; 记进程?: boolean }): Promise<boolean | "跳过" | "再看"> {
    const 自动 = 自动提交中.current;
    自动提交中.current = false;
    // T-0548：选终止保存前确认一次（终止 = 线索流失，之后不能记沟通）
    if (!自动 && 终止免下一步) {
      const 客户名 = draft.kind === "add_lead" && draft.name ? `「${draft.name}」` : "";
      const 确认了 = await 问后果({ 题: `确认终止这条线索${客户名}？`, 后果: [{ 标: "之后", 级: "危", 话: 终止确认话 }], 是: "确认终止", 否: "再想想", 做: () => undefined });
      if (!确认了) { setErr("已取消终止，没写"); return "跳过"; } // 人自己点了「再想想」：不算没写进去，批量清单里记成跳过
    }
    const 交时号码签 = 号码签;
    const 交时客户名 = draft.kind === "add_lead" ? draft.name : null;
    发换({ 类: "写中", id: proposal.id }); // 点确认这一刻就同步报给换人状态：重画前不能再换人（等重画后的效果才报，中间那一小段仍能换）
    setState("saving");
    setErr(""); set另说(""); set记过问(null);
    set回收站号(null);
    set公海号(null);
    set公海销售号(null);
    set公海去(null);
    set无效号(null);
    set同事号(null);
    set在推个数(null);
    set挂靠(null);
    set我名下客户(null);
    set撞上客户名(null);
    // 确认完这张卡就没有输入框了：焦点原来在卡里的，送回对话框，让人接着说下一句
    const 焦点在卡里 = !!根.current?.contains(document.activeElement);
    const 对话框 = 找对话框(根.current);
    /* 断网 / 服务端抛错：卡片回到能再点一次的样子，原因写在卡上（不然一直「写入中…」，合并清单也跟着锁死） */
    let r: Awaited<ReturnType<typeof applyProposal>>;
    try {
      const 选项 = { ...(proposal.卡号 ? { 卡号: proposal.卡号 } : {}), ...(proposal.段号 ? { 段号: proposal.段号, 行纹: proposal.行纹, 段批: proposal.段批 } : {}), ...(要再记() ? { 再记: true } : {}), ...(proposal.留样 && 初稿.kind === "add_lead" ? { 初稿: Object.fromEntries(系统补格.map((k) => [k, 初稿[k]])) } : {}), ...(要存截图 || (记到客户 && 有名片原图(proposal.id)) ? { 首条附件: true } : {}), ...(记到客户 ? { 记到客户 } : {}), ...(首联 ? { 首联 } : {}), ...(自动 ? { 来源: "粘贴直写" as const } : {}), ...(批?.已占客户 && 要提交的.kind === "add_plan" && 批.已占客户.current.size ? { 同批已占客户: [...批.已占客户.current] } : {}), ...(批 && 要提交的.kind === "add_plan" ? 批计划选项(批, 写给谁(读换(), proposal.id) || 要提交的.customerId) : {}) };
      // 写入用的客户编号只认换人状态里的那位
      const 写给 = 写给谁(读换(), proposal.id);
      // 换人刚落定、草稿（编号 / 现值 / 项目）还没跟上：不写，免得编号是新那位、现值和项目是旧那位
      if (能换人 && (!草稿对得上(读换(), proposal.id, draft as { customerId?: string; 现值?: Record<string, string> }) || (draft.kind === "add_followup" && !!draft.projectId && Array.isArray(跟进项目们) && !跟进项目们.some((x) => x.id === draft.projectId)))) { 发换({ 类: "写败", id: proposal.id }); setState("idle"); setErr("客户刚换过，这一下没写，请再点一次确认"); return false; }
      const 交的 = 写给 && 可换人的卡(proposal) && 写给 !== 要提交的.customerId ? ({ ...要提交的, customerId: 写给 } as Proposal) : 要提交的;
      const 答 = await 问同款回款再记(问后果, (照记回款) => {
        const 带 = 照记回款 ? { ...选项, 照记回款 } : 选项;
        return 问单位名再存((确认单位名) => applyProposal(交的, 确认单位名 || Object.keys(带).length ? { ...带, ...(确认单位名 ? { 确认单位名 } : {}) } : undefined));
      });
      // 回款重复记、人选了不记：卡回到能确认的样子；批量确认里记成跳过
      // 卡已经切走：框画不出来、人没选过，按没记处理，话留给新挂上的那张
      if (!答) { if (记号 && !还挂着.current) 留下没写话(记号, "没写入：和已有的一笔一样，要记请再点确认"); 发换({ 类: "写败", id: proposal.id }); setState("idle"); setErr(没记话); return "跳过"; }
      r = 答;
    } catch (e) {
      setState("idle");
      // 报错不直出英文（25C）：老版本动作说刷新、断网说网络；别的英文原文进日志，卡上一句中文
      // 卡上要先说「没写进去」，再说原因（ai-status 用例钉的样子）；原因走 25C 的中文化，英文原文进日志
      const 因 = 给人看的错(e, "网络或服务出错", "AI 卡");
      const 防重 = !!proposal.卡号 && (draft.kind === "add_followup" || draft.kind === "project_followup" || draft.kind === "payment_add" || draft.kind === "add_lead" || draft.kind === "add_plan" || draft.kind === "update_customer" || draft.kind === "set_status");
      const 类 = 认动作错(e); // 回包丢了浏览器报的不只「断网」一种（502 错页、流断了、超时）；旧版本动作没执行过。带卡号防重的卡不能说「没写进去」（T-1361、T-1445），别的卡照旧
      setErr(防重 && 类 && 类 !== "旧版本" ? "没收到回应，可能已经写进去了；再点一次不会重复记" : 没记下话(draft, 因.startsWith("没写进去") ? 因 : `没写进去：${因}，可以再点一次`));
      return false;
    }
    问.收(r, 首联); set记到(记到客户 ?? "");
    if (r.ok) {
      if (r.画像待补) 请画像建议(r.画像待补.项目, r.画像待补.跟进, true); // 记沟通卡记完补画像（T-1355）；粘贴直写服务端已自动填，不带这项
      if (批?.已占客户 && 要提交的.kind === "add_plan" && r.项目) { const 占 = (可换人的卡(proposal) && 写给谁(读换(), proposal.id)) || 要提交的.customerId; 批.已占客户.current.add(占); 占着.current = 占; if (!批.已占项目?.current.has(占)) 批.已占项目?.current.set(占, r.项目); }
      const 回执: 落印回执 = { at: dayjs().format("HH:mm"), 撤销: r.撤销, ...(r.画像项?.length ? { 画像项: r.画像项 } : {}), ...(r.项目 ? { 项目: r.项目 } : {}), ...(r.推进 ? { 推进: r.推进 } : {}), ...(r.提示 ? { 提示: r.提示 } : draft.kind === "update_customer" && draft.换人须转让 && draft.changes.some((x) => x.field === "salesOwnerName") ? { 提示: `负责人没改：${换人去转让话}` } : {}), ...(r.没填 ? { 没填: r.没填 } : {}), ...(r.直达 ? { 直达: r.直达 } : {}), ...(r.结果话 ? { 结果话: r.结果话 } : {}) };
      提醒未计入(r, describeProposal(draft, b.customer, 字段表, b), "content" in draft && typeof draft.content === "string" ? draft.content : undefined);
      set落印(回执);
      if (记号) 记下回执(记号, 回执);
      set刚("落印");
      setState("done");
      // 不再弹「已给某某记了一条…」：卡上落的那个印说的就是这件事，同一句话说两遍是噪音
      if (焦点在卡里) requestAnimationFrame(() => 对话框?.focus());
      // 名片建的线索：选的几张原图存成它（或建出来的主要联系人）的附件。存完再刷一次，附件数跟着出来
      if (r.附件去处) void 存名片原图(proposal.id, r.附件去处, set图错, () => router.refresh());
      else if (记到客户) void 存名片原图到沟通(proposal.id, r.首条附件票, set原图错, () => router.refresh());
      // 对话里带的截图（勾了的）：凭首条附件票传到新线索的首条沟通上
      if (要存截图 && 截图们) void 存对话截图(截图们, r.首条附件票, set图错, () => router.refresh());
      // 记下刚建的那位：接着单发的客户照片问一句要不要存到他名下（lib/card-scan/originals.ts）
      if (r.附件去处 && 要提交的.kind === "add_lead") {
        建出的去处.current = r.附件去处;
        记下刚建的(r.附件去处, [要提交的.name, 要提交的.contact].filter(Boolean).join(" · "));
      }
      /*
        **落库之后要刷这一页。**
        0.38.0 之前这张卡只出现在首页，首页没有会过期的列表，所以不刷也看不出来。
        面板提到全局之后它跟着到了每一页：在客户列表上确认「改成已签约」，
        卡片塌成一行绿字说改好了，而背后那张表还显示着旧状态——
        人要么以为没生效再点一次，要么就信了那张旧表。
        refresh 只重取服务端数据，不动这一屏的对话（那是模块级的，见 lib/agent/home-thread.ts）。
      */
      router.refresh();
      return true;
    }
    if (r.记过) { setState("idle"); set记过问({ 话: r.error, 记到客户, 首联 }); return "跳过"; }
    setState("idle"); if (换改期卡面(r, setDraft)) return "再看"; // 改期对不上：换卡面等人再点，不当出错（T-1373）
    setErr(没记下话(draft, 给人看的错(r.error, "没写进去，可以再点一次", "AI 卡")));
    set回收站号(r.回收站号 ?? null);
    set公海号(r.公海号 ?? null);
    set公海销售号(r.公海销售号 ?? null);
    set公海去(r.公海去 ?? null);
    set无效号(r.无效号 ?? null);
    set同事号(r.同事号 ?? null);
    set在推个数(r.在推个数 ?? null);
    set挂靠(r.挂靠 ?? null);
    set我名下客户(r.我名下客户 ?? null);
    set撞上客户名(r.我名下客户 ? 交时客户名 : null);
    set撞上后售签(r.后售 ? 交时号码签 : null);
    return false;
  }

  /** 撤销成了不弹提示：卡片原地褪回「等你确认」就是回答；没撤成，原因写在回执行里（原型 g.undo / g.notice） */
  async function undo(项们?: string[]): Promise<boolean> {
    if (!落印?.撤销) return false;
    set撤销中(true);
    set撤错("");
    let r: Awaited<ReturnType<typeof undoProposal>>;
    try {
      r = await undoProposal(落印.撤销, 项们);
    } catch (e) {
      const 因 = 给人看的错(e, "网络或服务出错", "AI 卡");
      set撤错(因.startsWith("没撤销成功") ? 因 : `没撤销成功：${因}，可以再点一次`);
      return false;
    } finally {
      set撤销中(false);
    }
    if (!r.ok) {
      // 补画像逐项退：这一项写入后被人改过，回执里这一项标成不能退，其余项照常能退
      if (项们?.length === 1 && r.原因) 记项态({ [项们[0]]: r.原因 === "已退" ? "已退" : "改过" }, r.说明);
      // 整卡撤销、各项都又改过：每一项标成不能退，下一步只在各项下面灰字显示一次（错误句不重复）
      else if (r.原因 === "改过" && r.说明) 记项态(Object.fromEntries(Object.keys(r.说明).map((k) => [k, "改过" as const])), r.说明);
      // 「又改过」只留一句事实、下一步在各项下面；「项目转走了」「带了自动推进」：服务端的话已经带着下一步（找谁改、从哪个入口改），原样给人看
      set撤错(给人看的错(r.error, "没撤销成功，可以再点一次", "AI 卡"));
      return false;
    }
    // 补画像只退了一部分（整卡撤销遇到写入后又改过的项、或者逐项退还剩别的项）：卡留在回执里，各项标上去向
    if (r.全退 === false) {
      记项态({ ...Object.fromEntries((r.退了 ?? []).map((k) => [k, "已退" as const])), ...Object.fromEntries((r.没退 ?? []).map((x) => [x.键, "改过" as const])) }, Object.fromEntries((r.没退 ?? []).filter((x) => x.说明).map((x) => [x.键, x.说明!])));
      if (r.没退?.length) set撤错(`${r.没退.map((x) => x.名).join("、")}：这一项写入后又改过，不能退`);
      return true;
    }
    撤完收尾(r.另说); r.连退?.forEach(报画像退回); return true;
  }
  function 撤完收尾(另说话 = "") {
    if (建出的去处.current) 忘掉刚建的(建出的去处.current); 建出的去处.current = null;
    // 回到「等你确认」：卡片还是那张，人可以改一改再确认，或者忽略。原地褪回铅笔，不重新浮现一遍
    if (占着.current) { 批?.已占客户?.current.delete(占着.current); 批?.已占项目?.current.delete(占着.current); 占着.current = null; }
    set落印(null); set刚("撤销"); set撤错("");
    set状态("idle"); set另说(另说话); if (记号) 清掉建议结果(记号);
    router.refresh();
  }

  function 记项态(增: 画像项态, 说明?: Record<string, string>) {
    set落印((cur) => {
      if (!cur) return cur;
      const 新 = { ...cur, 项态: { ...(cur.项态 ?? {}), ...增 }, ...(说明 && Object.keys(说明).length ? { 项说明: { ...(cur.项说明 ?? {}), ...说明 } } : {}) };
      if (记号) 记下回执(记号, 新);
      return 新;
    });
    router.refresh();
  }

  const 提示 = 等几格 ? 等几格 : 停用卡 ? "这张卡不能确认" : 项目超时 ? "没取到这位的项目，点「重试」" : 候选忙 ? "正在核对客户…" : 勾了.length === 0 ? (draft.kind === "update_customer" && 能勾的(draft).length === 0 ? 换人去转让话 : "一项都没选") : missing.length ? `还差${missing.join("、")}` : "";
  /* 往外报状态、交句柄。句柄里调的是最新这一次渲染的 提交 / undo（草稿改过的字段要跟着走），所以经 ref 转一道 */
  const 最新 = useRef({ 提交, undo, 能确认, setState });
  useEffect(() => {
    最新.current = { 提交, undo, 能确认, setState };
  });
  const 报Ref = useRef(报);
  useEffect(() => {
    报Ref.current = 报;
  });
  const 前态 = useRef(state);
  useEffect(() => {
    const 旧 = 前态.current; 前态.current = state;
    if (旧 === state) return;
    发换({ 类: state === "saving" ? "写中" : state === "done" ? "写好" : state === "denied" ? "忽略" : 旧 === "done" ? "撤销好" : "写败", id: proposal.id });
  }, [state, 发换, proposal.id]);
  const 能撤 = state === "done" && !!落印?.撤销;
  useUndoEcho(能撤 ? 落印?.撤销 : undefined, 撤完收尾, 记项态); // 项目页那边退回了同一条记录（T-1884）
  const 卡不可撤 = 是项目卡(draft.kind) && 不可撤销(draft.kind);
  useEffect(() => {
    报Ref.current?.(proposal.id, { 状态: state, 能确认, 缺: 提示, 能撤, 后果, 不可撤销: 卡不可撤, ...(draft.customerId ? { 客户id: draft.customerId } : {}), ...(落印?.结果话 ? { 结果话: 落印.结果话 } : {}) });
  }, [proposal.id, state, 能确认, 提示, 能撤, 后果, 卡不可撤, 落印?.结果话, draft.customerId]);
  /* 自动确认：记沟通卡的项目选项读回来那一刻只判一次——能确认就点，不能确认（要选项目、没项目…）就作罢并记下，
     人之后补齐字段也不替他点；点过的记号放模块表里，撤销、重挂载、失败后都不再自动点，失败留在卡上等人 */
  useEffect(() => {
    if (!自动确认 || proposal.记过 || !记号 || state !== "idle" || draft.kind !== "add_followup") return; // 带「已经记过」的留给人点（T-1431）
    if (跟进项目们 === undefined || 自动确认过(记号) || 候选忙 || 在换(读换())) return; // 候选还在取 / 有卡在换：等它们落定再判，不算「作罢」（和手点走同一个能不能确认）
    记下自动确认(记号); if (候选没查到) return; // 没查到有没有重名（超时 / 出错）：不替人写，留给人点
    if (!能确认) return;
    自动提交中.current = true;
    void 最新.current.提交();
  }, [自动确认, 记号, state, draft.kind, 跟进项目们, 能确认, 候选忙, 候选没查到, 换状态, 读换]);
  const 交句柄 = 批?.交句柄;
  useEffect(() => {
    if (!交句柄) return;
    交句柄(proposal.id, {
      提交: () => (最新.current.能确认 ? 最新.current.提交() : Promise.resolve(false)),
      撤销: () => 最新.current.undo(),
      忽略: () => 最新.current.setState("denied"),
    });
    return () => 交句柄(proposal.id, null);
  }, [交句柄, proposal.id]);

  if (state === "denied") return null;

  if (state === "done") {
    return (
      /* 确认之后这张卡**收成一条**：从建议的高度落到一行墨水回执。
         用 height: auto 的形变而不是直接换内容——直接换的话，下面的对话会往上跳一大截，
         人会以为自己点掉了什么东西 */
      <motion.div
        key="done"
        className="prop prop-done"
        initial={{ opacity: 0, height: 0 }}
        animate={{ opacity: 1, height: "auto" }}
        transition={{ duration: 时长.morph, ease: 曲线.morph }}
        style={{ overflow: "hidden" }}
      >
        <span className={`prop-seal${刚 === "落印" ? " is-new" : ""}`}>
          <CheckOutlined /> 已写入{落印 ? ` ${落印.at}` : ""}
        </span>
        <span className="prop-done-t" data-testid="prop-done-t">{落印?.结果话 ?? describeProposal(draft, b.customer, 字段表, b)}</span>
        <span className="prop-done-acts">
          {!视图中 && 落印?.撤销 && 还有项能退(落印) && !落印.项目指引 && (
            <button type="button" className="cli-link" onClick={() => void undo()} disabled={撤销中}>
              {撤销中 ? "撤销中…" : "撤销"}
            </button>
          )}
          {视图中 ? null : 反馈 ? (
            <span className="prop-done-item-s" data-testid="prop-feedback-done">谢谢反馈</span>
          ) : (
            <>
              <button type="button" className="cli-link" data-testid="prop-feedback-up" onClick={() => { set反馈("有用"); void 记AI有用(draft.kind, true, proposal.id).catch(() => {}); }}>有用</button>
              <button type="button" className="cli-link" data-testid="prop-feedback-down" onClick={() => { set反馈("没用"); void 记AI有用(draft.kind, false, proposal.id).catch(() => {}); }}>没用</button>
            </>
          )}
          <Link href={查看去处(draft, 落印)} className="cli-link">
            查看 <RightOutlined style={{ fontSize: 10 }} />
            <LinkPending />
          </Link>
        </span>
        {/* 顺带按必填推了一格 / 这条不算有效沟通（E-259）：各独占一行（回执句子，同其它回执折行，手机上没有悬停也看得全） */}
        {落印行们(落印).map((行) => (
          <span key={行.种} className="prop-done-push" role="status" data-testid={行.testid}>
            {行.话.includes(画像入口名) && (行.种 === "没填" ? 落印?.没填?.项目 : 落印?.项目) ? <ProfileUndoHint 话={行.话} projectId={(行.种 === "没填" ? 落印?.没填?.项目 : 落印?.项目)!} 客户={draft.customerId || undefined} testid="prop-done-push-hint" 行内 /> : 行.话}
          </span>
        ))}
        {落印?.画像项?.length ? (
          <ul className="prop-done-items" data-testid="prop-done-items">
            {落印.画像项.map((it) => {
              const 态 = 落印.项态?.[it.键];
              const 话 = `${it.名}：${it.旧文} → ${it.新文}`;
              return (
                <li key={it.键} className="prop-done-item" data-testid={`prop-done-item-${it.键}`}>
                  <span className="prop-done-item-t" title={话}>{话}</span>
                  {态 === "已退" ? (
                    <span className="prop-done-item-s">已退回</span>
                  ) : 态 === "回原值" ? (
                    <span className="prop-done-item-s is-long">已改回原值</span>
                  ) : 态 === "改过" ? (
                    <>
                      <span className="prop-done-item-s is-long">写入后又改过，不能退</span>
                      {落印.项说明?.[it.键] && 落印.项目 && <ProfileUndoHint 话={落印.项说明[it.键]} projectId={落印.项目} 客户={draft.customerId || undefined} testid={`prof-undo-hint-${it.键}`} />}
                    </>
                  ) : 落印.项目指引 || 视图中 ? null : (
                    <button type="button" className="cli-link prop-done-item-b" onClick={() => void undo([it.键])} disabled={撤销中} aria-label={`退回${it.名}`}>
                      退回
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        ) : null}
        {落印?.项目指引 && 落印.项目 && 落印.画像项?.some((x) => !落印.项态?.[x.键]) && (
          <>
            <span className="muted" data-testid="prop-done-pool">{落印.项目指引.状态}</span>
            <ProfileUndoHint 话={落印.项目指引.下一步} 异议id={落印.项目指引.异议id} 待裁定={落印.项目指引.待裁定} projectId={落印.项目} 客户={draft.customerId || undefined} 不链画像={落印.项目指引.可看 === false} testid="prof-undo-hint-project" />
          </>
        )}
        {撤错 && (
          <span className="prop-err prop-err-inline" role="alert">
            {撤错}
          </span>
        )}
        {图错 && (
          <span className="prop-err prop-err-inline" role="alert">
            {图错}
          </span>
        )}
        {原图错 && (
          <span className="prop-err prop-err-inline" role="alert">
            {原图错.话}
            {原图错.重试 && <Button size="small" type="link" onClick={原图错.重试}>重试</Button>}
          </span>
        )}
      </motion.div>
    );
  }

  return (
    /* key 分开：撤销后从回执回到这张卡时要重新挂载——同一个节点复用的话，
       回执那段高度动画留下的固定高度还在，卡片内容会溢出去压住下面的东西 */
    <motion.div
      key="pending"
      ref={根}
      className={`prop${刚 === "撤销" ? " is-unsealed" : ""}`}
      initial={刚 === "撤销" ? false : { opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      /* ⌘↵ = 点「确认」。光标在卡片里任何一个输入框时都管用——
         改完最后一个字段还要伸手去点按钮，是这张卡最烦的一下 */
      onKeyDown={(e) => {
        // 在合并清单里：⌘↵ 冒泡给清单，确认的是勾上的那几张
        if (!批 && (e.metaKey || e.ctrlKey) && 真回车(e)) {
          e.preventDefault();
          confirm();
        }
      }}
    >
      <div className="prop-h">
        <span className="prop-tag">AI 草稿</span>
        <span className="prop-t">{describeProposal(draft, b.customer, 字段表, b)}</span>
      </div>
      <div className="prop-why">{draft.reason}</div>
      {稿.提示}
      {记过问 && <ChatSeenAsk 话={记过问.话} disabled={state === "saving"} 不用={() => { set记过问(null); setState("denied"); }} 再记={() => { 定再记(); void 提交(记过问.记到客户, 记过问.首联); }} />}
      {proposal.记过 && !记过问 && <div className="prop-why" data-testid="chat-seen">{proposal.记过}</div>}
      {能换人 && <ProposalCandidates 最初={proposal} 原={proposal.customerId!} 现={draft} 忙={state === "saving"} 换={setDraft} 自己={proposal.id} 同换={库} 带条={!批} />}

      <ConfigProvider componentDisabled={state === "saving" || !!等几格 || undefined}><div className="prop-body" inert={!!等几格}>
        {是项目卡(draft.kind) && <ProjectProposalFields draft={draft as 项目卡} setDraft={(p) => setDraft(p)} 没存上={err} />}{draft.kind === "project_followup" && <FollowCardContact 没存上={err} 卡号={proposal.卡号} 段={{ 段号: proposal.段号, 行纹: proposal.行纹, 段批: proposal.段批 }} 按项目 附={卡上附带(draft)} customerId="" type={draft.type} contactId={draft.contactId} projectId={draft.targetId} content={draft.content} onPick={(id) => setDraft({ ...draft, contactId: id })} 记中={记进程中} onNoted={() => { const 回执 = { at: dayjs().format("HH:mm"), 结果话: 已记进程话 }; set落印(回执); if (记号) 记下回执(记号, 回执); setState("done"); router.refresh(); }} />}
        {draft.kind === "set_status" && (
          <Field label={draft.field === "followStatus" ? "跟进状态" : "决策状态"} 现值={现值文本(draft, draft.field, b)}>
            <Select
              size="small"
              style={{ width: 160 }}
              placeholder="选一个"
              value={draft.to || undefined}
              options={(draft.field === "followStatus" ? FOLLOW_STATUSES : DECISION_STATUSES).map((v) => ({ value: v, label: statusLabel(b, v) }))}
              onChange={(v) => setDraft({ ...draft, to: v })}
            />
          </Field>
        )}

        {/* 改档案：模型只写要改的那几项，每项按自己的类型渲染。
            负责人 / 渠道 / 推荐人是名字不是 id——落库时服务端解析，重名会拒绝 */}
        {draft.kind === "update_customer" &&
          draft.changes.map((chg, i) => {
            if (draft.换人须转让 && chg.field === "salesOwnerName") return <div key={chg.field} className="prop-note" role="note" data-testid="prop-owner-transfer">{换人去转让话}</div>;
            const spec = 字段表[chg.field];
            const 改这项 = (v: string) => setDraft({ ...draft, changes: draft.changes.map((c, j) => (j === i ? { ...c, value: v } : c)) });
            return (
              <Field
                key={chg.field}
                label={spec.label}
                现值={现值文本(draft, chg.field, b)}
                勾={逐项 ? { 上: 勾了.includes(i), 切: (v) => set勾了(v ? [...勾了, i] : 勾了.filter((x) => x !== i)) } : undefined}
                block={spec.kind === "text" && chg.field === "remark"}
              >
                {spec.kind === "enum" ? (
                  <Select
                    size="small"
                    style={{ width: 160 }}
                    placeholder="选一个"
                    value={chg.value || undefined}
                    options={(spec.values ?? []).map((v) => ({ value: v, label: chg.field === "grade" ? v : statusLabel(b, v) }))}
                    onChange={改这项}
                  />
                ) : spec.kind === "date" ? (
                  <DatePicker
                    size="small"
                    format="YYYY-MM-DD"
                    placeholder="选个日期"
                    value={chg.value ? dayjs(chg.value) : null}
                    onChange={(d) => 改这项(d ? d.toISOString() : "")}
                  />
                ) : chg.field === "remark" ? (
                  <Input.TextArea size="small" autoSize={{ minRows: 2, maxRows: 6 }} value={chg.value} onChange={(e) => 改这项(e.target.value)} />
                ) : (
                  <Input
                    size="small"
                    style={{ width: 220 }}
                    value={chg.value}
                    placeholder={spec.kind === "name" ? "写名字，不是编号" : ""}
                    onChange={(e) => 改这项(e.target.value)}
                  />
                )}
              </Field>
            );
          })}

        {/* 老对话存档里的商机卡（建议工具 2026-11-11 已删）：商机已并入项目，不给填也不给确认，dashboard/apply.ts 同样拦 */}
        {draft.kind === "add_opportunity" && <div className="prop-err">{商机卡停用话}</div>}

        {draft.kind === "add_contract" && (
          <>
            <Field label={签约叫(b) === "订单" ? "订单金额" : "签约金额"}>
              <AmountTextInput aria-label="金额" prefix={币种符号(draft.currency || b.currency)} currency={draft.currency || b.currency} value={draft.amount} onChange={(n) => setDraft({ ...draft, amount: n })} />
            </Field>
            <Field label={签约叫(b) === "订单" ? "订单确认时间" : "签约日期"}>
              <DatePicker size="small" format="YYYY-MM-DD" allowClear={false} value={draft.signedAt ? dayjs(draft.signedAt) : null} onChange={(d) => d && setDraft({ ...draft, signedAt: d.toISOString() })} />
            </Field>
            <Field label="备注" block>
              <Input.TextArea size="small" autoSize={{ minRows: 1, maxRows: 4 }} value={draft.remark} onChange={(e) => setDraft({ ...draft, remark: e.target.value })} />
            </Field>
          </>
        )}

        {/* 改渠道：渠道负责人只存在于渠道上，客户档案里没有这个字段 */}
        {draft.kind === "update_channel" && (
          <>
            <Field label="渠道">
              <Input size="small" style={{ width: 200 }} value={draft.channelName} onChange={(e) => setDraft({ ...draft, channelName: e.target.value })} />
            </Field>
            <Field label="渠道负责人">
              <Input size="small" style={{ width: 160 }} value={draft.ownerName} placeholder="写姓名，不填就不改" onChange={(e) => setDraft({ ...draft, ownerName: e.target.value })} />
            </Field>
            {/* 电话也摆出来：模型给了就看得见、改得了（原来这一格不画，确认时却照写进库） */}
            <Field label="电话" 现值={现值文本(draft, "phone", b)}>
              <Input size="small" style={{ width: 160 }} value={draft.phone} placeholder="不填就不改" onChange={(e) => setDraft({ ...draft, phone: e.target.value })} />
            </Field>
            <Field label="备注" block 现值={现值文本(draft, "remark", b)}>
              <Input.TextArea size="small" autoSize={{ minRows: 1, maxRows: 4 }} value={draft.remark} placeholder="不填就不改；填了会整段换掉原来的备注" onChange={(e) => setDraft({ ...draft, remark: e.target.value })} />
            </Field>
          </>
        )}

        {draft.kind === "add_followup" && (
          <>
            <Field label="类型">
              <Select
                size="small"
                style={{ width: 160 }}
                value={draft.type}
                options={跟进类型们(外贸精简(b)).filter((t) => !是待办类型(t.value) || t.value === draft.type).map((t) => ({ value: t.value, label: t.label }))}
                onChange={(v) => setDraft({ ...draft, type: v })}
              /><NeedPhoneHint 话={err} customerId={跟进客户} projectId={draft.projectId} />
            </Field>
            <Field label="时间">
              <PastDatePicker className="prop-f-time"
                size="small"
                showTime={{ format: "HH:mm" }}
                format={["YYYY-MM-DD HH:mm", "MM-DD HH:mm"]}
                allowClear={false}
                value={dayjs(draft.occurredAt)}
                onChange={(d) => d && setDraft({ ...draft, occurredAt: d.toISOString() })}
              />
            </Field>
            <Field label="内容" block>
              <div className="prop-f-stack">
                <Input.TextArea
                  size="small"
                  autoSize={{ minRows: 2, maxRows: 8 }}
                  value={draft.content}
                  onChange={(e) => setDraft({ ...draft, content: e.target.value })}
                />
                {/* 无意义沟通（F-052）：边改边说一行，判为无意义的服务端（saveFollowUp）不存 */}
                <FollowMeaningLine 内容={draft.content} 类型={draft.type} 说结果 复制={复制} />
              </div>
            </Field>
            {要挂项目 && 跟进项目们!.length > 1 && (
              <Field label="关联项目">
                <Select
                  size="small"
                  className="prop-proj-pick"
                  aria-label="关联项目"
                  placeholder="选一个在推项目"
                  value={draft.projectId && 跟进项目们!.some((x) => x.id === draft.projectId) ? draft.projectId : undefined}
                  options={跟进项目们!.map((x) => ({ value: x.id, label: x.name }))}
                  onChange={(v: string) => setDraft({ ...draft, projectId: v })}
                />
              </Field>
            )}
            {项目超时 && 跟进客户 && (
              <div role="note" className="prop-err prop-f-block" data-testid="prop-proj-timeout">
                没取到这位客户的项目（网络慢了），先别确认{" "}
                <button type="button" className="cli-link" data-testid="prop-proj-retry" onClick={() => set项目重试((n) => n + 1)}>重试</button>
              </div>
            )}
            {跟进客户 && <FollowCardContact 卡号={proposal.卡号} 段={{ 段号: proposal.段号, 行纹: proposal.行纹, 段批: proposal.段批 }} customerId={跟进客户} type={draft.type} contactId={draft.contactId} projectId={draft.projectId} content={draft.content} occurredAt={draft.occurredAt} onPick={(id) => setDraft({ ...draft, contactId: id })} 记中={记进程中} onNoted={() => { const 回执 = { at: dayjs().format("HH:mm"), 结果话: 已记进程话 }; set落印(回执); if (记号) 记下回执(记号, 回执); setState("done"); router.refresh(); }} />}{要挂项目 && 跟进项目们!.length === 1 && <Field label="关联项目"><span className="prop-proj-one">{跟进项目们![0].name}</span></Field>}{跟进客户 && 项目缓存[跟进客户]?.建好 && <div role="note" className="prop-f-block fu-np-ask">{项目缓存[跟进客户]?.建好}</div>}
            {跟进没项目 && draft.kind === "add_followup" && (
              <div role="note" className="prop-err prop-f-block">
                {(跟进客户 && 项目缓存[跟进客户]?.没项目话) || 沟通没项目话}
                {跟进能建项目
                  ? <>{" "}<Link href={`/customers/${draft.customerId}?建项目=1`}>去建项目<LinkPending /></Link>{" "}<QuickNurture 样="链接" customerId={draft.customerId} on建好={(r) => set项目缓存((m) => ({ ...m, [draft.customerId]: { 项目们: r.项目们, 能建: true, 建好: 建好话(r) } }))} /></>
                  : 跟进客户 && 项目缓存[跟进客户]?.没项目话 ? null : `（${请负责人建项目话}）`}
              </div>
            )}
          </>
        )}

        {draft.kind === "add_plan" && (
          <>
            <Field label="时间">
              <DatePicker className="prop-f-time"
                size="small"
                showTime={!isCalendarDate(draft.plannedAt) && { format: "HH:mm" }}
                format={isCalendarDate(draft.plannedAt) ? ["YYYY-MM-DD", "MM-DD"] : ["YYYY-MM-DD HH:mm", "MM-DD HH:mm"]}
                allowClear={false}
                placeholder="选个时间"
                value={draft.plannedAt ? dayjs(draft.plannedAt) : null}
                onChange={(d) => d && setDraft({ ...draft, plannedAt: isCalendarDate(draft.plannedAt) ? d.format("YYYY-MM-DD") : d.toISOString() })}
              />
              <Checkbox checked={!isCalendarDate(draft.plannedAt)} onChange={e => setDraft({ ...draft, plannedAt: e.target.checked ? dayjs(draft.plannedAt || undefined).toISOString() : dayjs(draft.plannedAt || undefined).format("YYYY-MM-DD") })}>指定钟点并到点提醒</Checkbox>
            </Field>
            {钟点注(draft) && <div className="pc-clock-note">{钟点注(draft)}</div>}
            {b.projectMode && <PlanProjectPick customerId={我换?.现 ?? draft.customerId} value={draft.projectId} onBlocked={set计划被挡} onChange={(id) => setDraft((d) => (d.kind === "add_plan" ? { ...d, projectId: id } : d))} 改期={draft.改下一步?.项目} />}<PlanRescheduleLine 标={draft.改下一步} plannedAt={draft.plannedAt} projectId={draft.projectId} onChange={(标) => setDraft((d) => (d.kind === "add_plan" ? { ...d, 改下一步: 标 } : d))} />
            <Field label="方式">
              <OptionInput size="small" style={{ width: 140 }} placeholder="选一种或直接填" allowClear={false} value={draft.method} options={FOLLOW_METHODS} onChange={(v) => setDraft({ ...draft, method: v })} />
            </Field>
            <Field label="谈什么" block>
              <Input size="small" value={draft.subject} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} />
            </Field>
          </>
        )}

        {draft.kind === "add_lead" && (() => {
          // 认图认出来的卡（2026-11-01）：改了哪格或点掉黄标，那格就不用再确认
          const 待 = new Set(draft.待确认 ?? []);
          const 点掉 = (k: 线索待确认格) => () => {
            const 剩 = (draft.待确认 ?? []).filter((x) => x !== k);
            setDraft({ ...draft, 待确认: 剩.length ? 剩 : undefined });
          };
          const 改 = (k: 线索待确认格, v: string) => {
            const 剩 = (draft.待确认 ?? []).filter((x) => x !== k);
            setDraft({ ...draft, [k]: v, 待确认: 剩.length ? 剩 : undefined });
          };
          const 认图卡 = draft.id.startsWith("card-");
          // 企业版卡上国家、城市总摆着（和新建向导一样能填），别的版本照旧有值才出
          const 企卡 = !!(企 && 渠道名们);
          // 企业版的微信 / 邮箱 / WhatsApp 并进了「联系方式」几行（企卡号码），这里只剩国家、城市
          // 省、区县、详细地址、职位：模型认出来了才摆出来（11-18，原来没这几格，说了也落不进库）
          const 新格 = (k: string) => k === "province" || k === "district" || k === "address" || k === "position";
          const 有值才摆 = (k: string) => 新格(k) && !!draft[k as "province"];
          const 多格 = ([["position", "职位", 110], ["country", "国家", 110], ["province", "省", 110], ["city", "城市", 110], ["district", "区县", 110], ["address", "详细地址", 200], ["wechat", "微信", 160], ["email", "邮箱", 200], ["whatsapp", "WhatsApp", 150]] as const)
            .filter(([k]) => (企卡 ? k === "country" || k === "city" || 有值才摆(k) || 待.has(k) : !新格(k) && (认图卡 || draft[k] || 待.has(k))));
          const 有区域 = !!(draft.country?.trim() || draft.province?.trim() || draft.city?.trim() || draft.district?.trim() || draft.address?.trim());
          // 市场成员选自动分配（P-转-26）：业务线那格换成只读说明，按落库时同一套（线索卡地址）算出的客户区域定线；没落进客户 / 项目 = 未填提示
          const 区域定线中 = !!企?.按区域 && draft.分配方式 === 1;
          const 卡上地址 = 线索卡地址(draft);
          // 指定分配：负责人下拉只列能被指定的（参与状态正常的销售 / 销售管理，加我自己），不等服务端拒
          const 负责人选项 = (draft.分配方式 === 0 ? 指定选项(企?.成员 ?? [], 方向可指定(企?.可指定, 企?.指定候选表, draft.业务线), 企?.我id, draft.ownerId, 方向可指定(企?.暂停可指定, 企?.暂停候选表, draft.业务线)) : 企?.成员 ?? []).filter((o) => 同线.能选(o.value));
          return (
          <>
            <Field label={企卡 ? "客户名称（组织 / 公司）" : "名称"} 待={待.has("name") ? 点掉("name") : undefined}>
              <Input size="small" style={{ width: 企卡 ? 200 : 160 }} placeholder={企卡 ? 名称框提示 : "姓名或公司名"} value={draft.name} onChange={(e) => 改("name", e.target.value)} />
            </Field>
            {/* 灰字（PR-7 摘来）：企业版全称选填；没填、像人名的摆一行，不拦（P-抬头-13 / 16） */}
            {企卡 && 全称提示(draft.name, true) && <div className="prop-name-hint fullname-hint" data-testid="fullname-hint" title={全称提示(draft.name, true) ?? undefined}>{全称提示(draft.name, true)}</div>}
            <Field label={企卡 ? "联系人姓名" : "联系人"} 待={待.has("contact") ? 点掉("contact") : undefined}>
              <Input size="small" style={{ width: 140 }} placeholder="可留空" value={draft.contact} onChange={(e) => 改("contact", e.target.value)} />
            </Field>
            {/* 企业版：联系方式 = 类型 + 号码几行（11-17 员工反馈「只能填电话」），和联系人表单同一套类型；别的版本照旧一格电话 */}
            {企卡 ? (
              <Field label="联系方式" block 待={待.has("联系方式") ? 点掉("联系方式") : undefined}>
                <联系方式格 行们={draft.联系方式 ?? []} 改={(行们) => { const 剩 = (draft.待确认 ?? []).filter((x) => x !== "联系方式"); setDraft({ ...draft, 联系方式: 行们, 待确认: 剩.length ? 剩 : undefined }); }} />
              </Field>
            ) : (
              <Field label="电话" 待={待.has("phone") ? 点掉("phone") : undefined}>
                <Input size="small" className="prop-num-val" placeholder="可留空" value={draft.phone} onChange={(e) => 改("phone", e.target.value)} />
              </Field>
            )}
            {多格.map(([k, 叫, 宽]) => (
              <Field key={k} label={叫} 待={待.has(k) ? 点掉(k) : undefined}>
                <Input size="small" style={{ width: 宽 }} placeholder="可留空" value={draft[k] ?? ""} onChange={(e) => 改(k, e.target.value)} />
              </Field>
            ))}
            {/* 国家 / 城市写进哪一格由人定（11-04：「摩洛哥客户」分不清是客户、联系人还是项目所在地），不进备注 */}
            {企卡 && 有区域 && (
              <Field label="国家 / 城市填到" block>
                <Checkbox.Group
                  value={draft.区域去处 ?? []}
                  options={(Object.keys(区域去处叫法) as 区域去处[]).map((k) => ({ value: k, label: 区域去处叫法[k] }))}
                  onChange={(v) => setDraft({ ...draft, 区域去处: (v as 区域去处[]).length ? (v as 区域去处[]) : undefined })}
                />
              </Field>
            )}
            <Field label={渠道名们 ? "渠道" : "来源"}>
              {/* 企业版：只能从启用中的渠道里选，不能自己填（11-05 客户：「来源只能采用选项，不能采用填写（无相关选项需和上级沟通）」）。
                  渠道名常很长：下拉不跟输入框同宽，按内容撑开（11-04） */}
              {渠道名们 ? (
                <Select
                  size="small"
                  style={{ width: 200 }}
                  showSearch
                  placeholder="选渠道"
                  value={draft.source || undefined}
                  options={渠道名们.map((n) => ({ value: n, label: n }))}
                  popupMatchSelectWidth={false}
                  classNames={{ popup: { root: "opt-popup-full" } }}
                  notFoundContent="没有这个渠道，请找上级添加"
                  onChange={(v: string) => setDraft({ ...draft, source: v })}
                />
              ) : (
                <OptionInput size="small" style={{ width: 130 }} allowClear={false} value={draft.source} options={b.sources} onChange={(v) => setDraft({ ...draft, source: v })} />
              )}
            </Field>
            {/* 企业版建成项目：首条沟通的下一步计划 + 时间（开了超时回收都必填，11-05）；别的版本不显示 */}
            {渠道名们 && (企卡 || 要下一步) && (
              <Field label="下一步计划">
                <Input size="small" style={{ width: 200 }} placeholder={要下一步 ? "必填，一句话" : "可留空"} maxLength={100} value={draft.下一步 ?? ""} onChange={(e) => setDraft({ ...draft, 下一步: e.target.value || undefined })} />
              </Field>
            )}
            {渠道名们 && (
              <Field label={企卡 || 要下一步 ? "下一步时间" : "下一步"}>
                <DatePicker
                  size="small"
                  aria-label="下一步时间"
                  {...下一步选择器属性()}
                  style={{ width: 170 }}
                  disabledDate={(d) => d.isBefore(dayjs(), "day")}
                  value={draft.nextAt ? dayjs(选择器取值(draft.nextAt)) : null}
                  onChange={(d) => setDraft({ ...draft, nextAt: d ? d.format("YYYY-MM-DD HH:mm") : "" })}
                />
              </Field>
            )}
            {/* 企业版建成项目时不读「状态」（dashboard/apply.ts 的 建成项目），选了也没用：不摆下拉，直接写明会建成什么（10-30 交互审核 P0-4） */}
            {企卡 && 企 ? (
              <>
                {企.分配方式们.length > 0 && (
                  <Field label="分配方式" block>
                    <Select
                      size="small"
                      style={{ width: 160 }}
                      placeholder="选一种"
                      value={判显 ? 判显值(判稿, draft.分配方式) : draft.分配方式}
                      options={判显 ? 市场分配选项(企.分配方式们) : 企.分配方式们.map((x) => ({ value: x.i, label: x.名 }))}
                      onChange={(v: number | "终止") => {
                        // 市场判定（E-951，Even 12-18）：不摆「合不合格」，分配方式下拉多一项「终止」，选了才多一格终止原因
                        if (!判显) return setDraft({ ...draft, 分配方式: v as number });
                        const r = 选分配后(v, 判稿);
                        setDraft({ ...draft, 市场判定: r.稿, 分配方式: r.分配方式 });
                      }}
                    />
                    {typeof draft.分配方式 === "number" && !(判显 && 判稿?.去向 === "终止") && 分配说明[draft.分配方式] && <span className="muted" style={{ fontSize: 12 }}>{分配说明[draft.分配方式]}</span>}
                  </Field>
                )}
                {判显 && 判定格们(判稿, (n) => setDraft({ ...draft, 市场判定: n }), { size: "small", 窄: true }).map((c) => (
                  <Field key={c.key} label={c.label} block>
                    {c.el}
                    {c.注 && <span className="muted mj-note">{c.注}</span>}
                  </Field>
                ))}
                {(企.分配方式们.length === 0 || draft.分配方式 === 0) && (
                  <Field label="项目负责人">
                    <Select size="small" style={{ width: 160 }} showSearch optionFilterProp="label" placeholder="选一位" value={draft.ownerId || undefined} options={负责人选项} onChange={(v) => setDraft({ ...draft, ownerId: v })} />
                    {同线.话 && <span className="muted mj-note" data-testid="lead-card-owner-cleared">{同线.话}</span>}
                  </Field>
                )}
                {/* 指定分配时间（11-17 PR3）：指定分配、自动分配才有，和新建项目同一格（components/ScheduleAssignInput.tsx） */}
                {(draft.分配方式 === 0 || draft.分配方式 === 1) && (
                  <Field label="分配时间" block>
                    <ScheduleAssignInput size="small" value={draft.定时分配 ?? null} onChange={(v) => setDraft({ ...draft, 定时分配: v ?? undefined })} />
                  </Field>
                )}
                {区域定线中 ? (
                  <Field label="分配方向" block>
                    {(() => {
                      // 默认：落库时同一套地址（线索卡地址）认出的区域 → 卡上手机号 → 我的事业部；人改了按改的（只交改过的，服务端同顺序算默认）
                      const 默认 = 默认分配方向({
                        客户: 卡上地址.客户, 项目: 卡上地址.项目, 本人线: 企?.本人线 ?? null,
                        号们: [...(draft.联系方式 ?? []).filter((r) => r.kind === "phone").map((r) => r.value), draft.phone,
                          // 只留了 WhatsApp 的按国际号读（审核 11-18 P1-6，服务端 向导号们 同顺序）
                          ...[...(draft.联系方式 ?? []).filter((r) => r.kind === "whatsapp").map((r) => r.value), draft.whatsapp].filter((x): x is string => !!x?.trim()).map((whatsapp) => ({ whatsapp }))],
                      });
                      const 选 = draft.分配方向;
                      return (
                        <>
                          <Select size="small" className="dir-select-w110" placeholder="内贸 / 外贸" data-testid="lead-card-direction" value={选 ?? 默认.线 ?? undefined}
                            options={(["内贸", "外贸"] as const).map((v) => ({ value: v, label: v }))} onChange={(v) => setDraft({ ...draft, 分配方向: v })} />
                          <span className={选 || 默认.线 ? "muted lead-region-line" : "prop-region-warn lead-region-line"} data-testid="lead-card-region-line">
                            {选 && 选 !== 默认.线 ? `你改成了${选}（默认${默认.线 ? 方向来源说明(默认) : "不限"}）` : 方向来源说明(默认)}
                          </span>
                        </>
                      );
                    })()}
                  </Field>
                ) : (
                  <Field label="业务线">
                    <Select size="small" style={{ width: 110 }} placeholder="选一条" value={draft.业务线} options={线下拉选项(取线锁(draft.分配方式).锁)} onChange={(v) => setDraft({ ...draft, 业务线: v })} />
                    {取线锁(draft.分配方式).市场 && 取线锁(draft.分配方式).话 && <span className="muted mj-note" data-testid="lead-card-bizline-lock">{取线锁(draft.分配方式).话}</span>}
                  </Field>
                )}
                <Field label="当前进程">
                  <Select size="small" style={{ width: 150 }} value={draft.节点} options={线索节点们.map((v) => ({ value: v, label: 显示节点名(v, 撞上后售, 企业版字典) }))} onChange={(v) => setDraft({ ...draft, 节点: v })} />
                </Field>
                {/* 指定回复时间（11-17，选填）：和新建项目同两格（components/ReplyWindowInput.tsx） */}
                <Field label="指定回复" block>
                  <ReplyWindowInput size="small" value={{ 开始: draft.指定回复开始 ?? null, 结束: draft.指定回复结束 ?? null }} onChange={(v) => setDraft({ ...draft, 指定回复开始: v.开始 ?? undefined, 指定回复结束: v.结束 ?? undefined })} />
                  <AssignReplyHint 方式={draft.分配方式} ownerId={draft.ownerId} 定时={draft.定时分配} 已填={!!(draft.指定回复开始 || draft.指定回复结束)} />
                </Field>
              </>
            ) : 渠道名们 ? (
              <Field label="建成" block>
                <span className="muted">负责人：我 · 阶段：线索 · {显示节点名(企业版字典.节点们.线索[0], 撞上后售, 企业版字典)} · 金额 0</span>
              </Field>
            ) : (
              <Field label="状态">
                <Select
                  size="small"
                  style={{ width: 120 }}
                  value={draft.status}
                  options={LEAD_STATUSES.map((v) => ({ value: v, label: v }))}
                  onChange={(v) => setDraft({ ...draft, status: v })}
                />
              </Field>
            )}
            <Field label="备注" block>
              <Input.TextArea size="small" autoSize={{ minRows: 1, maxRows: 5 }} placeholder="可留空" value={draft.remark} onChange={(e) => setDraft({ ...draft, remark: e.target.value })} />
            </Field>
            {/* 对话里带的截图（11-18）：缩略图 + 勾选，默认勾上；确认建好后存成这条线索首条沟通的附件，负责人能看到 */}
            {截图们 && (
              <Field label="截图" block>
                <div className="prop-shots">
                  {截图们.map((f, i) => <ShotThumb key={i} f={f} />)}
                  <Checkbox checked={存截图} onChange={(e) => set存截图(e.target.checked)}>
                    存成这条线索的附件（{截图们.length} 张，负责人能看到）
                  </Checkbox>
                </div>
              </Field>
            )}
          </>
          );
        })()}
      </div></ConfigProvider>

      {err && !((draft.kind === "add_followup" || (draft.kind === "project_followup" && draft.type === "WHATSAPP")) && 是缺手机号(err)) && (
        <div className="prop-err">
          {err}<去价链 话={err} projectId={(draft as { projectId?: string }).projectId} />
          {在推个数 != null && <div className="prop-err-act prop-err-note">{查重提示.在推个数(在推个数)}</div>}
          {挂靠 && <div className="prop-err-act"><AttachEntry key={挂靠.撞号id ?? "attach"} 露出={挂靠} 不给打开 取材料={() => (draft.kind === "add_lead" ? { 渠道: draft.source, 联系人: draft.contact, 原文: draft.remark } : {})} /></div>}
          {问.缺 && 记到 && draft.kind === "add_lead" && <FollowContactAsk 问={问} customerId={记到} content="" onPick={(id) => 提交(记到, { 联系人Id: id })} onNoted={() => {}} 建时记进程={() => 提交(记到, { 记进程: true })} />}
          {撞上我名下 && 要提交的.kind === "add_lead" && (
            <div className="prop-err-act">
              <Space size={8} wrap>
                <Button size="small" type="primary" data-testid="prop-attach-mine" onClick={() => void 提交(撞上我名下.id)}>记到这位客户上</Button>
                <span className="prop-err-note">卡上的项目和首条沟通记到这位客户上，不新建客户；联系人和号码不带过去</span>
              </Space>
            </div>
          )}
          {公海号 && (
            <div className="prop-err-act">
              {/* 没开分配方式选项时这一格是空、卡上仍有负责人：和 apply.ts 一样算指定了人 */}
              <DedupeClaimKey 卡上指定了人={draft.kind === "add_lead" && (draft.分配方式 === 0 || draft.分配方式 === undefined) && !!draft.ownerId} 类型={公海号.类型} 值={公海号.值} 渠道={{ 名: 要提交的.kind === "add_lead" ? 要提交的.source : null }} 带来的附件={要存截图 && 截图们 ? 截图们 : null} 领了={(话) => {
                // 领成了：这条已经落地，卡片置已处理（收成回执），不留可点的确认（再点会走同号再次录入，给自己发邀请、给原负责人加误报待办，F-061）
                set公海号(null);
                set公海销售号(null);
                const 回执: 落印回执 = { at: dayjs().format("HH:mm"), ...(话 ? { 提示: 话 } : {}) };
                set落印(回执);
                if (记号) 记下回执(记号, 回执);
                set刚("落印");
                setErr("");
                setState("done");
                router.refresh();
              }} />
            </div>
          )}
          {公海销售号 && (
            <div className="prop-err-act">
              <SalesClaimKey 客户id={公海销售号.客户id} 领了={(话) => {
                // 领成了：这条已经落地，卡片置已处理（收成回执），不留可点的确认（再点会走同号再次录入，给自己发邀请、给原负责人加误报待办，F-061）
                set公海号(null);
                set公海销售号(null);
                const 回执: 落印回执 = { at: dayjs().format("HH:mm"), ...(话 ? { 提示: 话 } : {}) };
                set落印(回执);
                if (记号) 记下回执(记号, 回执);
                set刚("落印");
                setErr("");
                setState("done");
                router.refresh();
              }} />
            </div>
          )}
          {公海去 && !公海号 && !公海销售号 && (
            <div className="prop-err-act">
              <Link href={公海去}><Button size="small">去公海页查看</Button><LinkPending /></Link>
            </div>
          )}
          {无效号 && (
            <div className="prop-err-act">
              <RestoreInvalidKey
                类型={无效号.类型}
                值={无效号.值}
                恢复了={(查, 服务端提示, 已不在) => {
                  // 恢复后客户回到普通公海：按服务端重查的结论说一句，卡片不再重复建档
                  const 号 = 无效号;
                  set无效号(null);
                  // 市场成员恢复后接上原来的「领取并记沟通」；别的人提示去公海领取 / 分配
                  const 能领 = 查.ok && 查.状态 === "公海待捞" && !!查.市场可领;
                  if (能领) set公海号({ 类型: 号.类型, 值: 查.值 });
                  else if (查.ok && 查.状态 === "公海待捞" && !查.原负责人是我) { const 去 = 公海查重链接(查.撞); if (去) set公海去(去); }
                  setErr(已不在 && 服务端提示 && !(查.ok && 查.状态 === "首次录入") ? 服务端提示 : 查.ok && 查.状态 !== "首次录入" ? (查.状态 === "公海待捞" && !能领 ? 查重提示.恢复后不能领 : 查.提示) : "");
                  router.refresh();
                }}
              />
            </div>
          )}
          {同事号 && (
            <div className="prop-err-act">
              <RepeatInquiryKey 类型={同事号.类型} 值={同事号.值} 负责人名={同事号.负责人名} 交销售={!!同事号.交销售} 渠道={{ 名: 要提交的.kind === "add_lead" ? 要提交的.source : null }} 建了={(话) => {
                // 重复咨询出口建成了：这条已经落地，卡片置已处理（收成回执），不留可点的确认 / 忽略（再点会被撞号拦下）
                set同事号(null);
                set挂靠(null);
                const 回执: 落印回执 = { at: dayjs().format("HH:mm"), ...(话 ? { 提示: 话 } : {}) };
                set落印(回执);
                if (记号) 记下回执(记号, 回执);
                set刚("落印");
                setErr("");
                setState("done");
                router.refresh();
              }} />
            </div>
          )}
          {回收站号 && (
            <div style={{ marginTop: 6 }}>
              <RescueKey
                类型={回收站号.类型}
                值={回收站号.值}
                捞回了={(查) => {
                  // 捞回来以后这个号就有主了：按服务端重查的结论说一句，卡片不再重复建档
                  set回收站号(null);
                  setErr(查.ok && 查.状态 !== "首次录入" ? 查.提示 : "");
                  router.refresh();
                }}
              />
            </div>
          )}
        </div>
      )}

      {另说 && <div className="prop-note" role="status">{另说}</div>}
      {批 ? (
        /* 清单里：确认 / 忽略在清单底部，这里只留提示 */
        (卡不可撤 || 提示) && (
          <div className="prop-foot">
            {卡不可撤 && (draft.kind === "customer_delete" && draft.走申请 ? <span className="prop-note">{删除走申请话}</span> : <span className="prop-err prop-err-inline">此操作不可撤销{draft.kind === "customer_delete" ? "（删后进回收站，30 天内可恢复）" : ""}</span>)}
            {提示 && <span className="prop-note">{提示}</span>}
          </div>
        )
      ) : (
      <div className="prop-foot">
        <button type="button" className="prop-ok" onClick={confirm} disabled={!能确认} title={后果}>
          <CheckOutlined /> {state === "saving" ? "写入中…" : 逐项 ? `确认选中 ${勾了.length} 项` : 后果 ? "确认，自动分出去" : "确认"}
        </button>
        {不能新建话 && <span className="prop-note" data-testid="prop-no-create-note">{不能新建话}</span>}
        {draft.kind === "add_lead" && !(判显 && 判稿?.去向 === "终止") && (draft.分配方式 === undefined || draft.分配方式 === 0 || draft.分配方式 === 3 || draft.分配方式 === 4) && <ReceiveOffNotice 负责人={draft.ownerId} 空即自己 />}
        {逐项 && (
          <button
            type="button"
            className="prop-no"
            onClick={() => set勾了(勾了.length ? [] : 能勾的(draft as Extract<Proposal, { kind: "update_customer" }>))}
            disabled={state === "saving"}
          >
            {勾了.length ? "全部取消" : "全部选上"}
          </button>
        )}
        <button type="button" className="prop-no" onClick={() => setState("denied")} disabled={state === "saving"}>
          <CloseOutlined /> 忽略
        </button>
        {卡不可撤 && (draft.kind === "customer_delete" && draft.走申请 ? <span className="prop-note">{删除走申请话}</span> : (
          <span className="prop-err" style={{ margin: 0 }}>
            此操作不可撤销{draft.kind === "customer_delete" ? "（删后进回收站，30 天内可恢复）" : ""}
          </span>
        ))}
        {/* 后果整句写在屏上（不只放悬停）：⌘↵ 之前人就看得见 */}
        {后果 && <span className="prop-consequence" title={自动分整句(1)}>{自动分整句(1)}</span>}
        <span className="prop-note">{提示 || <Shortcut>确认前不会写入任何数据 · ⌘↵</Shortcut>}</span>
      </div>
      )}
      <span className="u-contents" onKeyDown={(e) => e.stopPropagation()}>{后果框}</span>{/* ⌘↵ 在框里别冒到卡上再确认一次 */}
    </motion.div>
  );
}

/**
 * 企业版新线索卡的联系方式（11-17）：老卡的电话 / 微信 / 邮箱 / WhatsApp 几格并成「类型 + 号码」几行（电话当手机），
 * 老格清掉（不然确认时 buildProposal 又把它们并回来，人删掉的行会复活）；那几格的「待确认」并成一个。一行都没有给一行空的手机
 */
function 企卡号码(p: Proposal): Partial<Extract<Proposal, { kind: "add_lead" }>> {
  if (p.kind !== "add_lead") return {};
  const 行们 = 线索号码行(p);
  const 老格 = new Set<线索待确认格>(["phone", "wechat", "email", "whatsapp"]);
  const 待 = p.待确认 ? [...new Set(p.待确认.map((k) => (老格.has(k) ? "联系方式" as const : k)))] : undefined;
  return {
    联系方式: 行们.length ? 行们 : [{ kind: 线索号码种类[0].kind, value: "" }],
    phone: "", wechat: undefined, email: undefined, whatsapp: undefined,
    待确认: 待?.length ? 待 : undefined,
  };
}

const 换人去转让话 = "换负责人要写原因，请到客户页点「客户转让」";
/** 改档案能勾的几项：换负责人须走客户转让的那一项不算 */
function 能勾的(p: Extract<Proposal, { kind: "update_customer" }>): number[] {
  return p.changes.flatMap((c, i) => (p.换人须转让 && c.field === "salesOwnerName" ? [] : [i]));
}

/** 这个字段现在显示成什么。状态类的要走业务配置里的叫法，不能直接摆库里存的值 */
function 现值文本(p: Proposal, field: string, b: BusinessConfig): string | undefined {
  const v = p.现值?.[field];
  if (v === undefined) return undefined;
  if (field === "followStatus" || field === "decisionStatus") return v ? statusLabel(b, v) : "";
  return v;
}

/** 确认之后「查看」去哪：新线索去建成的项目，项目类卡去那个项目，删客户回客户列表 */
/** 整卡「撤销」还有没有意义：补画像的每一项都已退回 / 写入后又改过时没有了（只剩「查看」） */
function 还有项能退(r: 落印回执): boolean {
  return !r.画像项?.length || r.画像项.some((x) => !r.项态?.[x.键]);
}

function 查看去处(p: Proposal, 落印: 落印回执 | null): string {
  // 去项目的：服务端确认时算好的最终地址（落印.直达，跳转优化 PR-A：不经过 /projects/<id> 的重定向那段空白），没有的照旧给项目页
  if (p.kind === "add_lead") return 落印?.项目 ? 落印.直达?.[落印.项目] ?? `/projects/${落印.项目}` : "/leads";
  if (p.kind === "update_channel") return "/channels";
  if (p.kind === "customer_delete") return "/customers";
  if (p.kind === "contact_update") return p.customerId ? `/customers/${p.customerId}` : "/customers";
  if (是项目卡(p.kind)) {
    const q = p as 项目卡;
    const id = 落印?.项目 || q.projectId || (q.kind === "project_node" || q.kind === "project_followup" || q.kind === "lead_verify" || q.kind === "payment_add" ? q.targetId : "");
    return id ? 落印?.直达?.[id] ?? `/projects/${id}` : "/projects";
  }
  return `/customers/${p.customerId}`;
}
