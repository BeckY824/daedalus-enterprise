"use client";

import { 禁已过钟点 } from "@/lib/project-core/next-step-picker";
import { 空显 } from "@/lib/empty-value";
import DatePicker from "@/components/BusinessDatePicker";

import { isCalendarDate } from "@/lib/schedule-date";
import { 是逾期 } from "@/lib/overdue";
import { 滚法 } from "@/lib/reduced-motion";
import { requiredText, 没填好话, 是没填好话, 跳到第一处 } from "@/lib/form-validation";
import { useFormReject, type 字段对照 } from "@/components/form-reject";

import { useEffect, useRef, useState } from "react"; import HandoverTextArea, { type 光标 } from "@/components/HandoverTextArea";
import { useRouter } from "next/navigation";
import { useShellNavGo } from "@/lib/nav-pending";
import { Modal, Form, Input, Select, InputNumber, Row, Col, Button, Checkbox, Space, Typography } from "antd";
import SaveButton from "@/components/SaveButton";
import { showUndo } from "@/components/UndoBar";
import { DownOutlined, ThunderboltOutlined } from "@/components/icons";
import { FOLLOW_TYPES, FOLLOW_RECORD_STATUSES, FOLLOW_TYPE_MAP, 跟进类型们 } from "@/lib/constants";
import { dayjs, fmtDateTime } from "@/lib/utils";
import { saveFollowUp, saveTask, savePlan } from "@/actions/customer-detail-actions"; import { 读同客户上一条 } from "@/actions/follow-pick-actions"; import { completePlan } from "@/actions/task-actions";
import { 请画像建议 } from "@/lib/profile-suggest-event"; import { 请拒绝提示 } from "@/lib/enterprise/refusal-ai-client";
import { 项目沟通须知, 记项目沟通Action, type 项目沟通须知结果 } from "@/actions/project-followup-actions";
import { 回公海文案, 回公海颜色, 预演回收日 } from "@/lib/enterprise/recycle-text";
import { 下一步文字上限 } from "@/lib/project-core/project-fields";
import { parseFollowUpDraft } from "@/actions/follow-draft-actions"; import { useContactAskBox } from "./useContactAskBox"; import { 卡点字 } from "@/lib/biz-core/follow-contact-gate-words";
import { useBusiness } from "@/lib/business-client";
import { 外贸精简 } from "@/lib/business-config";
import AiWait from "@/components/AiWait"; import { useRecTime } from "@/components/FollowRec/use-rec-time"; import { FollowRecBox } from "@/components/FollowRec/FollowRecBox"; import { useFollowRec, 并内容, 纪要下一步 } from "@/components/FollowRec/use-follow-rec"; import { 是原文件 } from "@/components/FollowRec/pending-original";
import AiCost, { AiRemaining, useAiOutOfCredits } from "@/components/AiCost";
import { clearJob, runJob } from "@/lib/ai-jobs";
import { statusLabel } from "@/lib/business-config";
import { 只填没动过的, 跳过说明 } from "@/lib/fill-untouched";
import CustomerPick, { type 客户近况 } from "@/components/customer/CustomerPick";
import FollowMethodSelect, { InitiatorSelect, useFollowHabit, useFollowInitiators, useFollowMethods, 默认沟通方式, 默认发起主体 } from "@/components/FollowMethodSelect";
import { 对得上的方式, 方式对类型 } from "@/lib/follow-method";
import { useFormGuard } from "@/components/form-guard";
import { 卡点类型们, 影响等级们, 原因最多, 缺原因话, 清原因们, type 卡点默认 } from "@/lib/project-core/blocker-rules";
import { 选沟通附件 } from "@/components/FollowAttachments";
import { useFollowResend } from "@/components/FollowAttachResend";
import { 短沟通话of, 不算沟通的类型 } from "@/lib/biz-core/tri-state-quota";
import { 提醒未计入 } from "@/components/NotCountedTag";
import { MeaningNote, 意义话of, 内容没动不说, 首条状态条, 首条状态条要出, 拦与状态同因 } from "@/components/FollowMeaningLine"; import { 没联系上短句话 } from "@/lib/biz-core/tri-state-quota";
import { 附件of, 只有原文话 } from "@/lib/enterprise/follow-attach-kind";
import { useFollowJudge } from "@/components/useFollowJudge";
import { useSameCustomerCopy } from "@/components/useSameCustomerCopy";
import { 同号标题问题, 同号留痕标题不能改话, 是同号留痕 } from "@/lib/project-core/same-number-mark";
import { 自动推进话of } from "@/lib/project-core/auto-advance-text"; import { 现看到的版, 存后换版 } from "@/lib/project-core/next-step-ver"; import { 原约提示, 清掉约话, useAdopted约 } from "@/components/OldAppointment";
import { 顺排附带, type 顺排选 } from "@/lib/project-core/follow-next-plan";
import { AI计划行, 顺排下次跟进 } from "./NextPlanPick";
import QuickNurture, { 建好话, type 建好的培育 } from "@/components/QuickNurture";
import { 沟通没项目话, 请负责人建项目话, 要挂项目的类型, 售后回访主题 } from "@/lib/project-core/follow-needs-project-text";
import AfterSaleLockTag from "@/components/AfterSaleLockTag";
import { 动作出错话, 出错原话 } from "@/lib/stale-deploy"; import { 登录失效话 } from "@/lib/login-expired"; import { 认动作错, 给人看的错 } from "@/lib/action-error";
import { 本人改沟通过时话, 改格不收, 不能再改话 } from "@/lib/enterprise/follow-edit-text"; import { 是缺手机号 } from "@/lib/biz-core/wa-need-phone-text";
import { NoReachField, useNoReach } from "@/components/NoReachField"; import QuickDays from "@/components/QuickDays"; import { useFollowSubmit, type 后步 } from "@/components/use-follow-submit";

/**
 * 记沟通时顺手标的卡点（F-跟进-08）：类型「暂无卡点」= 不生成（11-01 答复 #5；服务端 沟通卡点 同一条规则）。
 * 11-19：只留类型、影响、阻碍原因；选了类型阻碍原因必填，标题、卡在哪儿去掉
 */
type 卡点值 = { type: string; impact: string | null; reasons: string[] };
const 空卡点: 卡点值 = { type: "暂无卡点", impact: null, reasons: [] };
/** 草稿带回的卡点：只认这三格（老草稿里的标题、描述丢掉），坏的退回「暂无卡点」 */
function 带回卡点(x: unknown): 卡点值 {
  const v = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  return {
    type: typeof v.type === "string" && (卡点类型们 as readonly string[]).includes(v.type) ? v.type : 空卡点.type,
    impact: typeof v.impact === "string" ? v.impact : null,
    reasons: Array.isArray(v.reasons) ? 清原因们(v.reasons) : [],
  };
}

/** 卡点那一块：摆在沟通内容和下一步之间，和项目详情「记一条沟通」一个样子（同一套 CSS）。「暂无卡点」只摆类型一格 */
function 卡点格({ 默认, 原因们, 值, on改 }: { 默认: 卡点默认; 原因们: string[]; 值: 卡点值; on改: (x: 卡点值) => void }) {
  const 暂无 = 值.type === "暂无卡点";
  return (
    <div className="follow-blocker" style={{ marginBottom: 16 }}>
      <div style={{ marginBottom: 4 }}>卡点<span style={{ color: "var(--text-muted)" }}>（选「暂无卡点」不生成；选了其他类型，记下时生成一个卡点）</span></div>
      <div className="follow-blocker-row">
        <Select aria-label="卡点类型" value={值.type} onChange={(v) => on改(v === "暂无卡点" ? 空卡点 : { ...值, type: v })} options={卡点类型们.map((v) => ({ value: v, label: v }))} />
        {!暂无 && <Select aria-label="卡点影响" allowClear value={值.impact} onChange={(v) => on改({ ...值, impact: v ?? null })} placeholder={`卡点影响（默认${默认.默认影响}）`} options={影响等级们.map((v) => ({ value: v, label: v }))} />}
      </div>
      {!暂无 && (
        <Select
          aria-label="阻碍原因" mode="tags" style={{ marginTop: 8, width: "100%", minWidth: 0 }} maxCount={原因最多} value={值.reasons}
          onChange={(v: string[]) => on改({ ...值, reasons: 清原因们(v) })}
          placeholder="阻碍原因（必填，可多选；没有合适的可以直接打字新增）" options={原因们.map((v) => ({ value: v, label: v }))}
        />
      )}
    </div>
  );
}

/** 「标题你改过，没动」里说的名字：和表单上的标签对得上，说短一点 */
const 字段名: Record<string, string> = {
  type: "类型",
  status: "状态",
  title: "标题",
  content: "内容",
  durationMinutes: "时长",
  occurredAt: "时间",
  contactId: "联系人",
  opportunityId: "商机",
};

/** 项目模式主区上的格子：校验没过的不在这里头，才去展开「更多」 */

/** 当前毫秒。放在组件外：解析计时在事件里用、逾期判断按每次渲染的此刻算（原来就是这样），不当成纯值缓存 */
const 此刻 = () => Date.now();
/** F-062（E-792）：下一步时间默认北京 08:30（快捷钮、默认值共用）；日期选择器仍可改成别的钟点 */
const 默认钟点的 = (d: ReturnType<typeof dayjs>) => d.hour(8).minute(30).second(0).millisecond(0);
const 主区格 = new Set(["customerId", "projectId", "type", "initiator", "content", "下一步", "下一步时间"]);

type Rec = {
  id?: string;
  /** 写入时间（T-1384）：改已有的，框里那句按它判，和服务端一致 */ createdAt?: string | null;
  type?: string;
  /** 企业版沟通方式（10-31）：编辑时带上，下拉摆它 */
  method?: string | null;
  /** 企业版发起主体（11-01）：编辑时带上；老记录是空 */
  initiator?: string | null;
  title?: string;
  content?: string;
  status?: string;
  duration?: number | null;
  occurredAt?: string;
  dueAt?: string | null;
  dueHasTime?: boolean | null;
  contactId?: string | null;
  contactName?: string | null;
  opportunityId?: string | null;
  opportunity?: { name: string } | null;
  participants?: string | null;
  /** 编辑时的版本号（J-105）：保存时交回去当闸门 */
  updatedAt?: string;
};

/** AI 速记解析出的"顺带创建"项，勾选后随跟进一起保存 */
type Extras = { 卡号?: string;
  tasks: { title: string; dueAt: string | null; checked: boolean }[];
  plan: { subject: string; plannedAt: string; method: string; checked: boolean } | null;
  followStatusSuggestion: string | null;
  decisionStatusSuggestion: string | null;
};

/**
 * 跟进表单。两处用：记录页（给了 customerId 和他的联系人、商机）和跟进页页头的「记录跟进」
 * （都不给，第一格挑人，挑中后联系人、商机、到期计划从 CustomerPick 取回来）。只有一份。
 */
/** 服务端拒绝的原因对到哪一格（按原因里的字找，越具体越靠前）；对不上的写在按钮上方一行，原因的话不改 */
const 沟通字段对照: 字段对照 = [
  [/下一步时间/, ["下一步时间"]],
  [/下一步/, ["下一步"]],
  [/发生时间/, ["occurredAt"]],
  [/标题/, ["title"]],
  [/联系人/, ["contactId"]],
  [/商机/, ["opportunityId"]],
  [/发起主体/, ["initiator"]],
  [/项目/, ["projectId"]],
  [/沟通内容|太短|内容/, ["content"]],
];

export default function FollowUpForm({
  open,
  onClose, 跳过, 跳着, 抬头,
  onSaved,
  附件补上了,
  customerId: 给定客户,
  预选客户,
  record,
  contacts: 给定联系人,
  opportunities: 给定商机,
  projects: 给的项目 = null,
  售后项目 = null,
  只记售后 = false,
  新建项目,
  没项目说法 = 沟通没项目话,
  aiEnabled,
  initialAiText,
  初内容,
  待收口计划 = null,
  完成了计划,
  有WhatsApp = false,
  只读 = false,
}: {
  open: boolean;
  onClose: () => void; 跳过?: React.MouseEventHandler<HTMLElement>; 跳着?: boolean; 抬头?: React.ReactNode; // 「先不填，下一位」、框顶那一行（T-1073）
  /** 新记一条保存成功时带上新沟通的 id（记录页用它就地读回这一条，沟通记录计数立即 +1；改旧的不带） */
  onSaved: (新id?: string) => void;
  /** 没传上的截图后来补传成了（T-1262）：记录页就地重读这一条 */
  附件补上了?: (id: string) => void;
  /** 记录页上给定；跟进页上不给，改由表单第一格挑 */
  customerId?: string;
  /** 不给 customerId 时预填的那一位（从某位客户带过来的） */
  预选客户?: { id: string; name: string } | null;
  record: Rec | null;
  /** 记录页上给；挑人时用挑中那位的 */
  contacts?: { id: string; name: string; position: string | null }[];
  opportunities?: { id: string; name: string }[];
  /**
   * 企业版只用项目时这位客户在推的项目（没结束、不在公海，最近动过的在前）。给了就把「关联商机」换成「关联项目」，
   * 新建默认选第一个（10-27 会议：「默认自动关联当前项目」）；编辑不改挂哪个项目，这一格不摆
   */
  projects?: { id: string; name: string }[] | null;
  /**
   * 售后回访（11-25，E-283）：我能记售后回访的交付结清项目。给了就在「关联项目」下拉里另列一组「已交付结清 · 售后回访」（从不默认选中）；
   * 选了它：锁着「售后回访」标、不摆卡点和下一步，换成「下次回访（选填）」，保存走 saveFollowUp（带 售后回访、下次回访排成计划）
   */
  售后项目?: { id: string; name: string }[] | null;
  /** 客户页「记售后回访」打开的（E-283 第 2 条）：标题写「记售后回访」，售后项目只有一个就默认选它（调用方 projects 给空，只列交付结清那组） */
  只记售后?: boolean;
  /**
   * 企业版沟通必须挂项目（11-17）：一个能记的在推项目都没有时，弹框里「新建项目」按钮开客户页那张新建项目表（框不关、写好的内容留着）；
   * null = 我不能新建项目，改说「请联系负责人先建项目」；不给（undefined）= 不摆这一块（别的版本）
   */
  新建项目?: (() => void) | null;
  /** 没项目时那一句：默认「这位客户还没有项目，先建一个项目再记沟通」；有在推项目、只是我都记不了时页面换一句 */
  没项目说法?: string;
  aiEnabled: boolean;
  /** 记录页顶部的速记框直接带过来的原文：打开即解析，少点一次 */
  initialAiText?: string;
  /** 打开新建跟进时内容里先带上的话（客户 AI 起草的话术「填进沟通」）；带回草稿时接在草稿后面 */
  初内容?: string;
  /**
   * 这位客户已经到期（今天或更早）的那条跟进计划（审查 M9）。
   * 记的这一笔多半就是在做那件事，所以新建时默认勾上「同时完成」——原来记完了，
   * 首页照样催「发二版阶梯报价已逾期 4 天」
   */
  待收口计划?: { id: string; subject: string; plannedAt: string; method: string } | null;
  /**
   * 勾着「同时完成」保存之后，服务端已一并完成，由记录页显示提示（带撤销和排下一次）。
   * 不给（跟进页上挑人时）就由这张表单自己完成，提示条里带撤销和去他记录页的路
   */
  完成了计划?: (p: { id: string; subject: string; plannedAt: string; method: string }, 已完成?: boolean, 欠附件?: boolean) => void;
  /**
   * 给定的这位档案里填了 WhatsApp 号：新建时类型默认 WhatsApp（2026-10-17 PR26 手测，和手机上一样）。
   * 挑人时看挑中那位的（近况.有WhatsApp）
   */
  有WhatsApp?: boolean;
  /**
   * 同事的客户（团队开了互看，2026-10-20）：只能记一条跟进。不给选提醒 / 任务、不带 AI 拆出来的待办和计划、不完成别人的计划
   * （服务端 saveFollowUp 同样拦）
   */
  只读?: boolean;
}) {
  const [form] = Form.useForm();
  // 标题不许写成「同号再次录入…」（系统留痕用语，same-number-mark.ts）；改的是同号留痕本身时标题框锁住、原样带回。服务端 saveFollowUp 同一判定
  const 原标题 = record?.id ? (record.title ?? null) : null;
  const 改的是同号留痕 = 是同号留痕(原标题);
  const 同号标题规则 = { validator: (_: unknown, v?: string) => { const 问题 = 同号标题问题(v, 原标题); return 问题 ? Promise.reject(new Error(问题)) : Promise.resolve(); } };
  const 标题说明 = 改的是同号留痕 ? 同号留痕标题不能改话 : "选填，填了会显示在沟通记录上";
  const AI已用完 = useAiOutOfCredits();
  const router = useRouter();
  /** 去别的页 / 详情：等新页时顶上的条亮（lib/nav-pending.ts）。用壳里那份：撤销条上点「去记录页」时表单早关了 */
  const 去页 = useShellNavGo();
  const b = useBusiness();
  const type = Form.useWatch("type", form);
  const method = Form.useWatch("method", form) as string | null | undefined;
  const dueAt = Form.useWatch("dueAt", form);
  const dueHasTime = Form.useWatch("dueHasTime", form) ?? true;
  const status = Form.useWatch("status", form);
  const 创建过期待办 = !record?.id && (type === "TASK" || type === "REMIND") && status !== "已完成" && dueAt && (dueHasTime ? dueAt.valueOf() < 此刻() - 60_000 : 是逾期(dueAt.format("YYYY-MM-DD")));

  /** 点「建一个培育项目」建好的（T-0763）：不等页面把新名单带回来，先并进「关联项目」，只有一个就自动选中；关框清掉 */
  const [刚建, set刚建] = useState<建好的培育 | null>(null);
  const projects = 给的项目 && 刚建 ? [...刚建.项目们, ...给的项目.filter((p) => !刚建.项目们.some((x) => x.id === p.id))] : 给的项目;
  /** 建好就换成新项目（之前在下拉里选过售后的不算）；几个要人选 */
  const 建好了 = (r: 建好的培育) => { set刚建(r); form.setFieldsValue({ projectId: r.项目们.length === 1 ? r.项目们[0].id : undefined }); };
  const projectId = Form.useWatch("projectId", form) as string | undefined;
  const 沟通时刻 = Form.useWatch("occurredAt", form) as ReturnType<typeof dayjs> | undefined;
  const 下一步时刻 = Form.useWatch("下一步时间", form) as ReturnType<typeof dayjs> | null | undefined;
  /** 顺便排下次跟进（T-0283）：只在没有项目的客户模式摆；项目模式的「下一步 + 下一步时间」就是项目下一步（T-0563），不重复摆 */
  const 顺排选值 = Form.useWatch("顺排选", form) as 顺排选 | undefined;
  /*
    选了关联项目（10-30 P0-3）：和项目详情「记一条沟通」走同一条路（记项目沟通Action）——
    要写下一步，阶段记在项目现在的阶段上（11-05 起不再问客户明确回复了吗）。能不能走这条路问服务端（项目沟通须知，只读）：
    不是组员、项目在公海、类型是待办 / 提醒，都照旧走 saveFollowUp
  */
  const 要须知 = open && !!projects && !record?.id;
  const [须知存, set须知存] = useState<{ id: string; r: 项目沟通须知结果 } | null>(null), [重读次, set重读次] = useState(0);
  useEffect(() => {
    if (!要须知 || !projectId) return;
    let 作废 = false;
    项目沟通须知(projectId).then(
      (r) => { if (!作废) set须知存({ id: projectId, r }); },
      () => { if (!作废) set须知存((旧) => (旧?.id === projectId && 旧.r.ok ? 旧 : { id: projectId, r: { ok: false, error: "" } })); },
    );
    return () => { 作废 = true; };
  }, [要须知, projectId, 重读次]);
  const 须知r = 须知存 && 须知存.id === projectId ? 须知存.r : null;
  /** 还在问：先别让保存，免得走错路 */
  const 须知问着 = 要须知 && !!projectId && !须知r;
  const 沿用过 = useAdopted约(projectId, () => form.getFieldValue("下一步时间"), () => form.setFieldsValue({ 下一步时间: 默认钟点的(dayjs().add(3, "day")) }));
  // 换项目等回话时先照上一个项目的样子摆：撤了格子再摆，填好的「下一步」会丢，保存就被拦（T-0519）
  const 摆的须知 = 须知r ?? (须知问着 ? 须知存?.r : null), 须知 = 要须知 && 摆的须知?.ok && 摆的须知.能记 ? 摆的须知 : null;
  const 项目模式 = !!须知 && type !== "TASK" && type !== "REMIND";
  /** 选的是交付结清的项目（服务端 项目沟通须知 回 售后回访）：这条只能记售后回访 */
  const 售后模式 = 项目模式 && 须知?.售后回访 === true;
  /** 无意义沟通（F-052）：边写边在内容框下面说一行；开关、占位词表一页取一次 */
  const 内容 = Form.useWatch("content", form) as string | undefined;
  /** 保存键上「没保存上」的原因（服务端拦「太短」、网络错……）：改了任何一格（含卡点、截图录音、方式）就收掉，不留着像是新内容也不行（11-26） */
  const 收错 = useRef<(() => void) | null>(null);
  /** 上一次没保存上的原因：本人限时改被拒的那几句（过了 30 分钟、客户进了公海、挂的项目记不了沟通）改哪格都改不好，改格不收（11-26 审查） */
  const 上次没成 = useRef<string | null>(null);
  /** 服务端拒绝（太短、版本、联系人不属于这位客户……）：对得上哪一格写在那格下面，对不上写在按钮上方一行，保存键的字不变（1215A-25） */
  const 拒 = useFormReject(form, 沟通字段对照);
  const 改了收错 = () => { if (!改格不收(上次没成.current)) { 收错.current?.(); 拒.清(); } };
  /**
   * 被拒之后这条再也改不成了（同项目页 EditFollowModal，11-26 审查）：过了 30 分钟（框里换成「已经超过…已清掉」、草稿清掉、之后不再存）、
   * 客户进了公海、挂的项目记不了沟通——保存灰掉、原因留在框里，不然点了只会再被拒一次
   */
  const [不能改, set不能改] = useState<string | null>(null);
  /** 锁住那句（同 不能改，保存键的回调里读最新的）：这句已经写在表单下方，不再浮在保存键上（11-26 审查：同一句显示两遍） */
  const 锁话 = useRef<string | null>(null);
  const 草稿停 = useRef(false);
  // 组件不随弹框卸载（destroyOnHidden 只拆里面）：关了再开，上一次的拒绝不带过来（state 在渲染时跟着 open 收，ref 在 effect 里收）
  const [认过的开, set认过的开] = useState(open);
  if (认过的开 !== open) {
    set认过的开(open);
    set不能改(null);
  }
  useEffect(() => {
    上次没成.current = null;
    锁话.current = null;
    草稿停.current = false;
  }, [open]);
  const 判定 = useFollowJudge(open);
  /*
    F-跟进-06：项目模式下主区只留沟通内容、卡点、下一步、下一步时间、截图录音，别的收进默认折叠的「更多」。
    AI 速记框里有字（带原文打开、或已解析过）就展开着，不然人看不到 AI 在干什么
  */
  const 收起 = 项目模式 && !!须知;
  // null = 没手动开关过：跟着 AI 速记框走（有字 / 解析过就开着）；true/false = 人点过，听人的（11-04：有字时点了也要能收起）
  const [更多开, set更多开] = useState<boolean | null>(null);
  const 更多区 = useRef<HTMLDivElement>(null);
  const [卡点, set卡点] = useState<卡点值>(空卡点);
  const [附件们, set附件们] = useState<File[]>([]);
  const 留着再传 = useFollowResend();
  // 选了下一步时间就预演回收日：和项目详情同一个算法，算不准（没底子）就不写
  const 预演 = 项目模式 && 须知 ? 预演回收日(须知.回收预演, 沟通时刻?.format("YYYY-MM-DD"), 下一步时刻 ? 下一步时刻.format("YYYY-MM-DD") : null) : null;

  const 挑人 = !给定客户;
  /** 挑中那位的近况：联系人、商机、到期计划都从这儿来。关框、保存时清掉 */
  const [近况, set近况] = useState<客户近况 | null>(null);
  /** 人亲手改过「跟进类型」没有：换人时没改过才跟着新那位有没有 WhatsApp 号走（2026-10-17 复测，同 PlanForm 人改过方式） */
  const 人改过类型 = useRef(false);
  /** 企业版字典里的沟通方式 / 发起主体；别的版本是 null（不摆发起主体，类型照旧） */
  const 方式们 = useFollowMethods();
  const 主体们 = useFollowInitiators();
  /** 这个人的习惯方式（11-17 客户答复「建议记录个人使用习惯」，lib/follow-habit.ts）：只在新记一条时问 */
  const 习惯 = useFollowHabit(open && !record?.id);
  /**
   * 新记一条的默认沟通方式：先按个人习惯（最近 20 条里用得最多、现在还能选的）；
   * 没有记录才照原来的：企业版字典里有「微信沟通」就默认它（11-01 客户答复 #2），否则跟着这一位有没有 WhatsApp 号走
   */
  const 默认方式 = (有号: boolean | undefined) => 习惯 && (方式们 ? !!习惯.method && 方式们.includes(习惯.method) : true)
    ? { type: 习惯.type, method: 习惯.method }
    : 方式们?.includes(默认沟通方式)
      ? { type: 方式对类型(默认沟通方式), method: 默认沟通方式 }
      : { type: 有号 ? "WHATSAPP" : "PHONE", method: null };
  const customerId = 给定客户 ?? 近况?.id;
  const contacts = 给定联系人 ?? 近况?.contacts ?? [];
  const opportunities = 给定商机 ?? 近况?.opportunities ?? [];
  // 换过客户的老沟通，原联系人 / 商机不在这位客户的下拉里：补一项显名字（不补会显成编号），原样存回
  const 联系人项 = contacts.map((c) => ({ value: c.id, label: c.position ? `${空显(c.name)}（${c.position}）` : 空显(c.name) }));
  if (record?.contactId && !contacts.some((c) => c.id === record.contactId)) 联系人项.push({ value: record.contactId, label: 空显(record.contactName ?? "原联系人") });
  const 商机项 = opportunities.map((o) => ({ value: o.id, label: o.name }));
  if (record?.opportunityId && !opportunities.some((o) => o.id === record.opportunityId)) 商机项.push({ value: record.opportunityId, label: record.opportunity?.name ?? "原商机" });
  // 外贸「关联商机 / 订单」里订单那一组（跟进挂订单）2026-10-29 随订单表一起删了，只挂商机
  /** 新建默认挂的项目：只有一个能记的在推项目才自动挂它；几个要人选，不猜（11-17 沟通必须挂项目） */
  const 默认项目 = 只记售后 ? (售后项目?.length === 1 ? 售后项目[0].id : undefined) : projects?.length === 1 ? projects[0].id : undefined;
  /** 企业版：一个能记的在推项目都没有，沟通（待办、提醒除外）记不了，先建项目 */
  const 没项目 = !!projects && projects.length === 0 && !售后项目?.length && !record?.id;
  /** 关联项目下拉：有售后回访那组就分两组（在推 / 已交付结清 · 售后回访），没有照旧平铺 */
  const 在推选项 = (projects ?? []).map((p) => ({ value: p.id, label: p.name }));
  const 项目选项: { label: string; value?: string; options?: { value: string; label: string }[] }[] = 售后项目?.length
    ? [...(在推选项.length ? [{ label: "在推", options: 在推选项 }] : []), { label: "已交付结清 · 售后回访", options: 售后项目.map((p) => ({ value: p.id, label: p.name })) }]
    : 在推选项;
  const 项目占位 = (projects?.length ?? 0) + (售后项目?.length ?? 0) > 1 ? "有几个项目，选一个" : "选择项目";
  /** 挑人时的「到期计划」和记录页同一个口径：最早那条没做完的，今天或更早到期 */
  const 收口计划 = 挑人
    ? 近况?.未完成计划 && !dayjs(近况.未完成计划.plannedAt).isAfter(dayjs().endOf("day")) ? 近况.未完成计划 : null
    : 待收口计划;

  function 换人(v: 客户近况 | null) {
    set近况(v);
    // 联系人、商机是上一位的，换了人就不作数了（AI 解析填进去的也一样）
    form.setFieldsValue({ contactId: undefined, opportunityId: undefined });
    // 类型人没碰过：跟着这一位有没有 WhatsApp 号走
    if (!record?.id && !record?.type && !人改过类型.current) form.setFieldsValue(默认方式(v?.有WhatsApp));
  }

  const 沟通 = useFollowSubmit(); const 录时 = useRecTime(form); const [aiText, setAiText] = useState(""); const 录音 = useFollowRec(projectId, { 有框: !record?.id && !不算沟通的类型.includes(type), 开: open && !record?.id, 入口: `新建跟进:${给定客户 ?? "挑人"}:${record?.type ?? ""}${initialAiText ? ":速记" : ""}`, 附件: { 们: 附件们, 改: set附件们 } });
  /** 这一次解析走到哪儿了：null = 没解析过；有「起」没结果 = 跑着 */
  const [解析, set解析] = useState<{ 起: number; 结果?: string; 出错?: string } | null>(null);
  const aiLoading = Boolean(解析 && !解析.结果 && !解析.出错);
  const [extras, setExtras] = useState<Extras | null>(null);
  /** 「同时完成那条到期计划」勾没勾。每次打开都重新默认勾上 */
  const [收口, set收口] = useState(true);
  /*
    解析也登记进任务表（lib/ai-jobs）：要十来秒，人会切去别的应用，
    答完了侧栏那条和系统通知会叫他回来。弹窗关了 = 不要了，任务一起清掉——
    清掉之后模型那边回来的结果不会再写回去，也就不会冒出一条「答完了」。
  */
  const 任务键 = `followup-parse:${customerId}`;
  /** 弹窗在解析途中被关掉：回来的结果没人接，不许再往一个已经关掉的表单里填 */
  const 这一次 = useRef(0);

  // AI 面板状态在关闭/保存事件里重置、不进 effect（react-hooks/set-state-in-effect 禁止）。存成 = 刚保存成功：选的录音不带到下一条，只关框的再开还选着
  function resetAi(存成 = false) {
    这一次.current++; if (存成) { 录音.选(null); 录音.存好清(); 沟通.换(); }
    clearJob(任务键);
    setAiText("");
    setExtras(null);
    set解析(null);
    // 下次打开「同时完成计划」重新默认勾上。在关闭的事件里复位，不放 effect（同上）
    set收口(true);
    set近况(null);
    set刚建(null);
    set更多开(null);
    set卡点(空卡点);
    set附件们([]); 顺.清();
    set速记错(null); set存后(null);
    set停下看(false); 问联系人.清();
  }
  const 顺 = useNoReach({ 键: projectId, 须知: !record?.id && 项目模式 ? 须知?.没联系上 : null, 重读: () => set重读次((n) => n + 1), 有凭据: !!录音.id || !!(附件of(附件们).录音通话 || 附件of(附件们).图片), 有通话记录: !录音.id && !!附件of(附件们).通话记录, 下一步: { 读: () => (form.getFieldValue("下一步") as string | undefined) ?? "", 写: (v) => { form.setFieldsValue({ 下一步: v }); 改了收错(); 记改(); } } });
  /*
    点外面不关、关前问一句、新建的草稿留在本机（2026-10-19 客户反馈，components/form-guard.tsx）。
    同一位客户的「新建跟进」是同一个弹窗；跟进页上挑人的，客户、联系人、商机不进草稿（下次重新挑）。
  */
  const 守 = useFormGuard({
    open,
    form,
    // 11-17 起改老记录也留草稿（只存改过的格子，键带记录编号）；速记框带原文打开的照旧不存（那是 AI 马上要填的）
    草稿键: initialAiText ? null : record?.id ? `编辑跟进:${record.id}` : `新建跟进:${给定客户 ?? "挑人"}:${record?.type ?? ""}`,
    编辑: !!record?.id,
    关: () => { resetAi(); onClose(); },
    填过: () => aiText.trim() !== "" || (卡点.type !== "暂无卡点" && 卡点.reasons.length > 0) || 附件们.length > 0,
    不存: 给定客户 ? ["projectId"] : ["customerId", "contactId", "opportunityId", "projectId"],
    // 表单外头也是人打的字：AI 速记框、卡点那一块；截图录音存不进来，带回时说要重选
    额外: {
      取: () => ({ aiText, 卡点, 录音: 录音.稿, 号: 沟通.取基号(), 沿用: 沿用过.取() }),
      放: (x) => {
        沟通.带回(x.号); 沿用过.带回(x.沿用); if (typeof x.aiText === "string") setAiText(x.aiText);
        if (x.卡点 && typeof x.卡点 === "object") set卡点(带回卡点(x.卡点));
        if (x.录音 !== undefined) 录音.带回(x.录音);
      },
    },
    附件数: () => 附件们.filter((f) => !是原文件(f)).length, // 纪要原文自己留着、带回时重新挂上
    afterOpenChange: 录音.记开完, on丢掉: 录音.清原文,
    // 带回的草稿里有方式：以草稿为准，个人习惯晚到也不盖它
    on带回: (v) => {
      if ("type" in v || "method" in v) 人改过类型.current = true;
      // 「填进沟通」带来的话不能被草稿盖掉：接在草稿的内容后面（同一段不重复接）
      if (初内容 && typeof v.content === "string") form.setFieldsValue({ content: 并内容(v.content, 初内容) });
    },
  });

  /** 人改了一格：草稿照存；过时被拒、草稿已清掉之后不再存 */
  const 记改 = () => { if (!草稿停.current) 守.改了(); };

  async function onAiParse() {
    return runParse(aiText);
  }

  async function runParse(text: string) {
    if (AI已用完) return;
    // 前置没过：就地写在速记框下面（role=alert），不弹顶部提示
    if (!customerId) return void set速记错(`先挑一位${b.customer}`);
    if (text.trim().length < 5) return void set速记错("先把沟通过程随手写几句");
    set速记错(null);
    const 轮 = ++这一次.current;
    const 起 = 此刻();
    set解析({ 起 });
    const 请求 = parseFollowUpDraft({ customerId, text });
    // 任务表只记「跑着 / 好了 / 出错」给侧栏和系统通知用；草稿本身由下面这条 await 接
    runJob<null>(
      任务键,
      () => 请求.then((r) => (r.ok ? { ok: true as const, value: null } : { ok: false as const, error: r.error })),
      undefined,
      { 名: "解析跟进速记", 去: `/customers/${customerId}` },
    );
    let res: Awaited<typeof 请求>;
    try {
      res = await 请求;
    } catch (e) {
      res = { ok: false, error: 出错原话(e, "解析失败，请重试") };
    }
    if (轮 !== 这一次.current) return;
    if (!res.ok) {
      set解析({ 起, 出错: res.error });
      return;
    }
    const d = res.draft;
    /*
      只填人没动过的格子（lib/fill-untouched.ts）。解析要十来秒，这期间人可能已经补了标题、改了类型——
      结果回来整个盖掉，他刚写的就没了。「重新解析」同理：上一轮 AI 填的没人碰过，照换；人改过的留着。
    */
    const { 填, 跳过 } = 只填没动过的(
      {
        // AI 认不出方式（回 OTHER）：类型不填，留着现在的（个人习惯 / 默认，lib/follow-habit.ts），同项目详情的 AI 录入
        ...(d.followUp.type !== "OTHER" ? { type: d.followUp.type } : {}),
        status: d.followUp.status,
        title: d.followUp.title || undefined,
        content: d.followUp.content,
        durationMinutes: d.followUp.durationMinutes,
        occurredAt: d.followUp.occurredAt ? dayjs(d.followUp.occurredAt) : dayjs(),
        contactId: d.followUp.contactId ?? undefined,
        opportunityId: d.followUp.opportunityId ?? undefined,
      },
      (name) => form.isFieldTouched(name),
    );
    form.setFieldsValue(填); if ("type" in 填) 人改过类型.current = true; // AI 认出的方式也算定了：一键建好项目时不冲回默认
    setExtras({
      卡号: res.卡号, tasks: d.tasks.map((t) => ({ ...t, checked: true })),
      plan: d.plan ? { ...d.plan, checked: true } : null,
      followStatusSuggestion: d.followStatusSuggestion,
      decisionStatusSuggestion: d.decisionStatusSuggestion,
    });
    // 做完留一行摘要在原地，替掉原来那条一闪就走的提示：人一眼看到 AI 认出了什么，再去核对下面的表
    const 摘要 = [
      d.followUp.type !== "OTHER" ? FOLLOW_TYPES.find((t) => t.value === d.followUp.type)?.label : null,
      d.followUp.status,
      d.plan?.plannedAt ? `下次 ${dayjs(d.plan.plannedAt).format("M 月 D 日")}` : null,
      d.tasks.length ? `${d.tasks.length} 条待办` : null,
      跳过说明(跳过, 字段名),
      `${((此刻() - 起) / 1000).toFixed(1)}s`,
    ].filter(Boolean);
    set解析({ 起, 结果: `已预填：${摘要.join(" · ")}` });
  }

  const autoParsed = useRef<string | null>(null);
  /**
   * 这一回打开是按哪条 record 初始化的；undefined = 关着、还没初始化。
   * 默认项目、有WhatsApp 晚到或后变时 effect 会再跑：原来整张表 resetFields，人选的类型、写的内容全没了（2026-10-28）。
   * 现在只在打开那一刻（关→开、换了一条 record）清表重填，之后只补空
   */
  const 初始化过 = useRef<Rec | null | undefined>(undefined); const 内容光标Ref = useRef<光标>(null);
  useEffect(() => {
    if (!open) {
      autoParsed.current = null;
      人改过类型.current = false;
      初始化过.current = undefined;
      return;
    }
    if (初始化过.current === record) {
      if (record?.id) return;
      // 项目还空着、人也没碰过才挂默认项目；类型人没改过才跟着有没有 WhatsApp 号走（同换人）
      if (默认项目 && form.getFieldValue("projectId") == null && !form.isFieldTouched("projectId")) form.setFieldsValue({ projectId: 默认项目 });
      if (!record?.type && !人改过类型.current) form.setFieldsValue(默认方式(有WhatsApp));
      // 发起主体字典晚到：新记的还空着就挂默认「我方发起」
      if (主体们?.includes(默认发起主体) && form.getFieldValue("initiator") == null) form.setFieldsValue({ initiator: 默认发起主体 });
      return;
    }
    初始化过.current = record;
    if (initialAiText && aiEnabled && !record?.id && autoParsed.current !== initialAiText) {
      autoParsed.current = initialAiText;
      setAiText(initialAiText);
      // 解析是异步网络调用，放到下一拍触发，不在 effect 里同步 setState
      const t = setTimeout(() => void runParse(initialAiText), 0);
      return () => clearTimeout(t);
    }
    if (record?.id) {
      form.setFieldsValue({
        ...record,
        occurredAt: dayjs(record.occurredAt),
        dueAt: record.dueAt ? dayjs(record.dueAt) : null,
        dueHasTime: !record.dueAt || !isCalendarDate(record.dueAt),
        durationMinutes: record.duration ? Math.round(record.duration / 60) : null,
      });
      form.setFields([{ name: "dueHasTime", touched: false }, { name: "dueAt", touched: false }]);
    } else {
      form.resetFields();
      form.setFieldsValue({
        ...(record?.type ? { type: record.type } : 默认方式(有WhatsApp)),
        initiator: 主体们?.includes(默认发起主体) ? 默认发起主体 : undefined,
        status: "已完成", dueHasTime: true,
        occurredAt: 录时.默认时刻(),
        projectId: 默认项目,
        ...(初内容 ? { content: 初内容 } : {}),
        // P-界面-34（原型 dt.follow）：下一步时间默认 3 天后，可改可清
        下一步时间: 默认钟点的(dayjs().add(3, "day")),
      });
    }
  // 只在开关面板、换记录时重置：runParse、initialAiText 这些每次渲染都变，放进来会把填到一半的表单清掉
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, record, form, 有WhatsApp, 默认项目, 方式们, 主体们, 习惯]);

  /*
    保存中：网慢时连点两下会建出两条一样的记录（跟进带的 AI 待办和计划也各建两份，2026-10-02 排查）。
    校验没过（validateFields 抛出）也会走 finally 放开
  */
  const [存着, set存着] = useState(false);
  /**
   * 存上之后框里就地说的几句（原型 g.save / g.notice：不弹顶部提示）：领取了、加进了待办、不算有效沟通、卡点生成了、自动推进了……
   * 错 = 存上了但有一块没成（附件 / 待办没存上、卡点没生成）：框不自己关，停下来让人看完点「知道了」
   */
  const [存后, set存后] = useState<{ 话: string; 错?: boolean }[] | null>(null);
  const [停下看, set停下看] = useState(false);
  /** 保存键对勾时的字（改的说「已保存」，新记的「已记下」） */
  const [成了字, set成了字] = useState("已记下");
  /** 存上之后、对勾放完才做的事（交给页面 onSaved、完成计划、列表页的撤销条）。SaveButton 的 成了 调它 */
  const 收尾 = useRef<(() => void) | null>(null);
  const 有错 = useRef(false);
  /** AI 解析前置没过（没挑人 / 没写几句）：速记框下面一行 */
  const [速记错, set速记错] = useState<string | null>(null);
  function 做收尾() {
    const f = 收尾.current;
    收尾.current = null;
    set存后(null);
    set停下看(false);
    f?.();
  }
  /** 关框：已经存上、在等对勾 / 停下来看的，关 = 收尾（照样交给页面刷新）；没存的照旧走离开守卫 */
  function 关或收尾() {
    沟通.弃(); if (收尾.current) 做收尾();
    else 守.要关();
  }
  function 存成了() {
    if (有错.current) set停下看(true);
    else 做收尾();
  }
  function 存后说(话们: { 话: string; 错?: boolean; 留?: boolean }[], 字 = "已记下") {
    有错.current = 话们.some((x) => x.错 || x.留);
    set存后(话们.length ? 话们 : null);
    set成了字(字);
  }

  const 问联系人 = useContactAskBox({ form, 给定客户, 卡点: 卡点字(卡点.type, 卡点.impact, 卡点.reasons), 再存: () => 保存().then((r) => { if (r.ok) 存成了(); return r; }), 记了进程: () => { resetAi(); 守.存好了(); onSaved(); }, 带录音: !!录音.id, 提交号: 沟通.号 }); // 沟通须有联系人（T-0727）：被拦时就地选人或记为项目进程
  /** 保存（原型 g.save）：转圈 → 对勾在保存键里；没成原因浮在键上方，框留着可以再点 */
  async function 保存(): Promise<{ ok: boolean; error?: string }> {
    if (收尾.current) return { ok: true }; // 已经存上、对勾还在：再点不再建一条（T-0519）
    if (存着) return { ok: false, error: "正在保存，请稍等" };
    if (不能改) return { ok: false, error: 不能改 };
    set存着(true);
    上次没成.current = null;
    拒.清();
    try {
      问联系人.起(); const r = await onOk(); 问联系人.收(r);
      if (!r.ok) {
        上次没成.current = r.error ?? null;
        const 锁 = 不能再改话(r.error);
        if (锁) {
          锁话.current = 锁;
          set不能改(锁);
          // 过时：同项目页，没保存的改动清掉（锁那句已经说了「已清掉」）；页面在 onOk 里已 router.refresh
          if (r.error === 本人改沟通过时话) {
            守.存好了();
            草稿停.current = true;
          }
          // 原因只写在表单下方（下面 csq-err），保存键上不再浮同一句（SaveButton 原因在别处）
          return { ok: false, error: 锁 };
        }
        if (!顺.收错(r.error)) 拒.落(r.error);
      }
      return r;
    } catch (error) {
      if (!error || typeof error !== "object" || !("errorFields" in error)) { const 话 = 动作出错话(error, (await 登录失效话()) ?? (!record?.id && 认动作错(error) === "网络" ? "没记上，字还在，再点一次" : "保存失败，请刷新确认结果后重试")); 拒.落(话); return { ok: false, error: 话 }; }
      // 收起来的「更多」里有格子没过（比如发生时间）：展开让人看到
      if (收起 && (error as { errorFields: { name: (string | number)[] }[] }).errorFields.some((e) => !主区格.has(String(e.name[0])))) set更多开(true);
      跳到第一处(form)(error); return { ok: false, error: 没填好话 }; // 红字在格下、焦点落第一处错格，按钮回原样（T-0273）
    } finally {
      set存着(false);
    }
  }

  async function onOk(): Promise<{ ok: boolean; error?: string }> {
    const 补 = 沟通.补(); if (补) return 补; // 沟通已记下，只补没存上的
    const v = await form.validateFields();
    if (须知问着) return { ok: false, error: "正在读这个项目的记法，请稍等再点" };
    const 谁 = 给定客户 ?? (v.customerId as string);
    const 名 = 近况?.name;
    const 要收口 = !record?.id && 收口计划 && 收口 ? 收口计划 : null;
    // 沟通必须挂项目（11-17）：没项目先不发，服务端也拦；框不关、写好的内容留着
    if (没项目 && 要挂项目的类型(v.type)) return { ok: false, error: 没项目说法 };
    if (项目模式 && 须知 && v.projectId) return 售后模式 ? 记售后回访(v, 谁, 要收口) : 记到项目(v, 谁, 要收口);
    // 顺便排下次跟进：选了就和这条沟通同一个事务落计划（附带.plan），没填好先在保存键上说，框不关
    const 顺排 = !record?.id && !只读 && !projects && 要挂项目的类型(v.type)
      ? 顺排附带({ 选: v.顺排选, 自定义日: v.顺排日 ? v.顺排日.format("YYYY-MM-DD") : null, 主题: v.顺排主题, 方式: 有WhatsApp ? "WhatsApp" : "电话沟通" }, new Date())
      : ({ ok: true, plan: null } as const);
    if (!顺排.ok) return { ok: false, error: 顺排.error };
    const res = await saveFollowUp(沟通.带号({
      id: record?.id,
      版本: record?.id ? record.updatedAt : null,
      customerId: 谁,
      type: v.type,
      method: 对得上的方式(v.type, v.method),
      initiator: v.initiator ?? null,
      title: v.title,
      content: v.content ?? "",
      status: v.status,
      durationMinutes: v.durationMinutes ?? null,
      occurredAt: v.occurredAt.toISOString(),
      dueAt: v.dueAt ? v.dueHasTime ? v.dueAt.toISOString() : v.dueAt.format("YYYY-MM-DD") : null,
      dueHasTime: !record?.id || record.dueHasTime != null || form.isFieldTouched("dueHasTime") || form.isFieldTouched("dueAt") ? Boolean(v.dueHasTime) : undefined,
      确认过期待办: 创建过期待办 && v.确认过期待办 === true,
      contactId: v.contactId ?? null,
      ...(projects ? (!record?.id ? { projectId: v.projectId ?? null } : {}) : { opportunityId: v.opportunityId ?? null }),
      participants: v.participants ?? null,
      // 经 AI 解析过才带原文：手工写的跟进没有"原文"这个概念
      sourceText: !record?.id && extras ? aiText : null, 卡号: extras?.卡号,
      ...(!record?.id && 附件们.length ? { 附件摘要: 附件of(附件们) } : {}),
      ...(!record?.id ? { 附带: {
        tasks: 只读 ? [] : extras?.tasks.filter((t) => t.checked).map(({ title, dueAt }) => ({ title, dueAt })) ?? [],
        // 手排的「下次跟进」优先于 AI 拆出来的那一条（附带只有一个计划位）
        plan: 顺排.plan ?? (!只读 && extras?.plan?.checked ? { subject: extras.plan.subject, plannedAt: extras.plan.plannedAt, method: extras.plan.method } : null),
        完成计划: 只读 ? undefined : 要收口?.id,
      } } : {}),
    }, [v.顺排选, v.顺排日?.format("YYYY-MM-DD"), v.顺排主题, 附件of(附件们)]));
    // 校验不通过时必须如实报错，否则界面照样提示成功、人以为已经存下了：原因写在保存键上，框留着
    if (!res.ok) {
      // 撞了版本（J-105）：页面上的数据先刷成最新的，人关框重开就是新的那一版，不然拿着旧版本再存还是被拦
      if (record?.id) router.refresh();
      return res;
    }

    resetAi(true);
    守.存好了(); if ("已认回" in res) router.refresh(); // 认回的没有重渲染页面
    const 话们: { 话: string; 错?: boolean }[] = [];
    // 客户三态（C12）：新记的这条不算有效沟通，另给一句轻提示（照常保存，不拦）
    const 短 = 短沟通话of(res);
    提醒未计入(res, undefined, v.content);
    if (短) 话们.push({ 话: 短 });
    // 客户上记的沟通顺带把名下项目按必填推了一格（saveFollowUp → 客户存了推项目）：说推了哪个、推到哪（不悄悄推，11-20）
    const 推 = 自动推进话of(res);
    if (推) 话们.push({ 话: 推 });
    // 顺手完成那条到期计划：记录页上提示由它出（带撤销、排下一次）
    if (要收口 && 完成了计划) {
      收尾.current = () => { onSaved(record?.id ? undefined : res.id); 完成了计划(要收口, true); };
    } else if (!挑人 || !名) {
      if (要收口) void window.desktopReminders?.刷新();
      if ("待办id" in res && res.待办id) {
        // 顺带建了待办：Dock 数和到点提醒要马上跟上
        void window.desktopReminders?.刷新();
        话们.push({ 话: "也加进了待办——到点会提醒你" });
      }
      if (!record?.id && "领取了" in res && res.领取了) 话们.push({ 话: "已领取，这位现在归你了" });
      收尾.current = () => onSaved(record?.id ? undefined : res.id);
    } else {
      // 跟进页上挑人记的：人留在原地（新的那行会亮一下）；顺手完成了计划的，顶部撤销条给撤销完成 + 去他记录页（沟通本身不撤，P-沟通-01）
      if (要收口) void window.desktopReminders?.刷新();
      收尾.current = () => {
        onSaved(record?.id ? undefined : res.id);
        if (!要收口) return;
        showUndo({
          话: `沟通已记下，计划「${要收口.subject}」一并完成`,
          撤销: async () => {
            const u = await completePlan(要收口.id, false).catch((出错) => ({ ok: false as const, error: 给人看的错(出错, "没撤销成，请稍后重试") }));
            void window.desktopReminders?.刷新();
            if (u.ok) router.refresh();
            return u;
          },
          另一个动作: { 话: `去${名}的记录页`, 做: () => 去页.push(`/customers/${谁}`) },
        });
      };
    }
    存后说(话们, record?.id ? "已保存" : "已记下");
    return { ok: true };
  }

  /**
   * 售后回访保存（11-25，E-283）：走 saveFollowUp（带 projectId + 售后回访: true）——下次回访只能从这里排（附带.plan，主题、afterSaleProjectId 服务端补），
   * 记项目沟通Action 不建计划。截图录音存好再传；完成到期计划、AI 拆出的待办同一个事务
   */
  async function 记售后回访(v: Awaited<ReturnType<typeof form.validateFields>>, 谁: string, 要收口: typeof 收口计划): Promise<{ ok: boolean; error?: string }> {
    const 项目名 = 售后项目?.find((p) => p.id === v.projectId)?.name ?? "";
    const 方式名 = 对得上的方式(v.type, v.method);
    const 计划方式 = 方式名 ?? FOLLOW_TYPE_MAP[v.type]?.label ?? "电话沟通";
    const 下次 = v.下次回访 as ReturnType<typeof dayjs> | null | undefined;
    const res = await saveFollowUp(沟通.带号({
      customerId: 谁, type: v.type, method: 方式名, initiator: v.initiator ?? null, title: v.title, content: v.content ?? "", status: v.status ?? "已完成",
      durationMinutes: v.durationMinutes ?? null, occurredAt: v.occurredAt.toISOString(), contactId: v.contactId ?? null, participants: v.participants ?? null,
      projectId: v.projectId, 售后回访: true, ...(附件们.length ? { 附件摘要: 附件of(附件们) } : {}),
      sourceText: extras ? aiText : null, 卡号: extras?.卡号,
      附带: {
        tasks: 只读 ? [] : extras?.tasks.filter((t) => t.checked).map(({ title, dueAt }) => ({ title, dueAt })) ?? [],
        plan: 只读 ? null : 下次 ? { subject: 售后回访主题(项目名), plannedAt: 下次.format("YYYY-MM-DD"), method: 计划方式 }
          : extras?.plan?.checked ? { subject: extras.plan.subject, plannedAt: extras.plan.plannedAt, method: extras.plan.method } : null,
        完成计划: 只读 ? undefined : 要收口?.id,
      },
    }, 附件们.map((f) => [f.name, f.size])));
    if (!res.ok) return res;
    if ("已认回" in res && !附件们.length) router.refresh();
    const 话们: { 话: string; 错?: boolean }[] = [];
    const 欠附件 = 附件们.length > 0 && await 传附件们(res.id);
    resetAi(true);
    守.存好了();
    const 短 = 短沟通话of(res);
    提醒未计入(res, undefined, v.content);
    if (短) 话们.push({ 话: 短 });
    if ("下次计划id" in res && res.下次计划id && 下次) 话们.push({ 话: `下次回访排在 ${下次.format("M 月 D 日")}` });
    if (要收口 && !只读 && 完成了计划) 收尾.current = () => { onSaved(res.id); 完成了计划(要收口, true, 欠附件); };
    else {
      if (要收口 && !只读) 话们.push({ 话: `计划「${要收口.subject}」一并完成` });
      if (("下次计划id" in res && res.下次计划id) || 要收口) void window.desktopReminders?.刷新();
      收尾.current = () => onSaved(res.id);
    }
    存后说(话们);
    return { ok: true };
  }

  /**
   * 沟通记下以后传截图录音。走 /api/attachments（fetch，不会重渲染）：记沟通回包里带回来的那一版还没有它们，
   * 记录页 onSaved 不再 router.refresh（跳转优化 PR-B），没勾待办、计划时后面就没有动作再刷，全传上了刷一次（审查 11-25）。
   * 有没传上的（含纪要原文）：不刷新（断着网一刷就是浏览器错误页），留着文件给「再传一次」，回 true（T-1262）
   */
  async function 传附件们(id: string) {
    const 没成: File[] = [], 刷 = () => { router.refresh(); 附件补上了?.(id); };
    let 原文欠 = false;
    const 错 = await 录音.传(id, 附件们, 刷, 没成, () => { 原文欠 = true; });
    if (没成.length) 留着再传(id, 没成, 错, 刷, 没成.length < 附件们.length);
    else if (!原文欠) router.refresh();
    return 没成.length > 0 || 原文欠;
  }

  /**
   * 项目模式保存：先走项目那条（记项目沟通Action，和项目详情一样建这条沟通、记阶段标记、可能自动推进、按需生成卡点；
   * 标题、另选的联系人、状态、时长、参与人一起交），再传截图录音，最后做顺带的（完成到期计划、AI 拆出的待办和计划）。
   * 后两步各自是一次请求，不和第一步同一个事务：第一步成了就算记下了，后面哪步没成单独说
   */
  async function 记到项目(v: Awaited<ReturnType<typeof form.validateFields>>, 谁: string, 要收口: typeof 收口计划): Promise<{ ok: boolean; error?: string }> {
    if (!须知) return { ok: false, error: "这个项目的记法没读到，请关掉重开" };
    // 11-19：选了卡点类型，阻碍原因必填（服务端 规整发布 同一条，挡在记沟通之前）
    if (须知.卡点默认 && 卡点.type !== "暂无卡点" && !卡点.reasons.length) return { ok: false, error: 缺原因话 };
    // 标题、另选的联系人、状态、时长、参与人随这一次一起交（服务端 认沟通额外），不再事后拿 saveFollowUp 补——普通成员不能改沟通了（M-权限-09）
    const 参 = 沟通.带号({
      ...顺.入参(), 卡号: extras?.卡号, 录音id: 录音.id, type: v.type, method: 对得上的方式(v.type, v.method), initiator: v.initiator ?? null, content: v.content ?? "", occurredAt: v.occurredAt.toISOString(),
      阶段: 须知.phase,
      下一步: v.下一步, 下一步时间: v.下一步时间 ? v.下一步时间.format("YYYY-MM-DD HH:mm") : null,
      额外: {
        title: v.title ?? null, contactId: v.contactId ?? null, status: v.status ?? "已完成",
        durationMinutes: v.durationMinutes ?? null, participants: v.participants ?? null,
      },
    }, [v.projectId, 卡点, 附件们.map((f) => [f.name, f.size])]);
    const r = await 记项目沟通Action(v.projectId, { ...参, 下一步版: 现看到的版(v.projectId, 须知.下一步版) }, 须知.卡点默认 ? 卡点 : undefined, 附件们.length ? 附件of(附件们) : undefined, 谁);
    if (!r.ok) return { ...r, error: "error" in r && r.error ? r.error : "没记上，请刷新后重试" };
    // 同项目详情的出口：沟通已存好，再异步请「补画像」建议卡（售后回访这条路不走这里）
    存后换版(v.projectId, 须知.下一步版, r); 守.存好了(); 草稿停.current = true; if ("已认回" in r && !附件们.length) router.refresh(); // 沟通已记下：之后断网也不再记一遍
    请画像建议(v.projectId, r.followUpId); 请拒绝提示(r.followUpId, v.content);
    const 没存上: string[] = [];
    let 欠 = false;
    if (附件们.length && r.followUpId) 欠 = await 传附件们(r.followUpId);
    else if (附件们.length) router.refresh();
    const 步们: 后步[] = 只读 ? [] : [
      ...(extras?.tasks.filter((x) => x.checked) ?? []).map((t, i) => ({ 类: "待办", 做: () => saveTask({ customerId: 谁, title: t.title, dueAt: t.dueAt, tagProjectId: v.projectId ?? null, 项目带的: true, 提交号: `${参.提交号}-t${i}` }) })),
      ...(extras?.plan?.checked ? [{ 类: "下次计划", 做: ((p) => () => savePlan({ customerId: 谁, subject: p.subject, plannedAt: p.plannedAt, method: p.method, tagProjectId: v.projectId ?? null, 项目带的: true, 提交号: `${参.提交号}-p` }))(extras.plan) }] : []),
      ...(要收口 ? [{ 类: "完成计划", 做: () => completePlan(要收口.id) }] : []),
    ];
    return 沟通.做后步(步们, (没成) => {
    没存上.push(...没成);
    const 已完成 = !!要收口 && !只读 && !没成.includes("完成计划");
    if (!只读 && (要收口 || extras?.tasks.some((x) => x.checked))) void window.desktopReminders?.刷新();
    resetAi(true);
    // 顺带的几件就地说在框里（不弹顶部提示）；有没成的（错）框停下来，看完点「知道了」
    const 话们: { 话: string; 错?: boolean; 留?: boolean }[] = [];
    const 顺话 = 顺.回执(r, !欠); if (顺话) 话们.push({ 话: 顺话, 留: true }); if ("撞上话" in r && r.撞上话) 话们.push({ 话: r.撞上话, 留: true });
    if (没存上.length) 话们.push({ 话: `沟通已记下，${没存上.join("、")}没存上，请到记录页补一下`, 错: true });
    if ("卡点" in r && r.卡点) 话们.push({ 话: `已生成卡点 ${r.卡点}` });
    if ("卡点没发" in r && r.卡点没发) 话们.push({ 话: `沟通记下了，卡点没生成：${r.卡点没发}`, 错: true });
    const 推话 = 自动推进话of(r);
    if (推话) 话们.push({ 话: [推话, "写了下一步" in r && !r.写了下一步 && "推前" in r ? 清掉约话(r.推前?.下一步时间) : null].filter(Boolean).join("；") });
    // 客户三态（C12）：这条不算有效沟通，另给一句轻提示（照常保存，不拦）
    const 短 = 短沟通话of(r);
    提醒未计入(r, undefined, v.content);
    if (短) 话们.push({ 话: 短 });
    if (已完成 && 完成了计划) 收尾.current = () => { onSaved(r.followUpId); 完成了计划(要收口!, true); };
    else {
      if (已完成) 话们.push({ 话: `计划「${要收口!.subject}」一并完成` });
      收尾.current = () => onSaved(r.followUpId);
    }
    存后说(话们);
    });
  }

  /*
    内容框下面那一行（F-052）：改已有的、内容没动的不说（服务端只在内容改了时拦）；
    AI 解析过的同样只量框里最后的内容，同服务端
  */
  const 意义话 = record?.id && 内容没动不说({ 新内容: 内容, 旧内容: record.content, 旧类型: record.type, 新类型: type }) ? null
    : 意义话of({ 内容, 类型: type, 写入: record?.createdAt, 标题: record?.title, 附件: 附件of(附件们), 没联系上: 顺.勾 }, 判定); const 没通短 = 意义话 === 没联系上短句话;
  // E-843：新记的沟通下面再挂实时状态条（拦的那句 + 状态条并存）；改已有的不挂
  // E-843：状态条与固化逐字一致——新记一条沟通时问一次同客户上一条（打开 / 换客户），之后本地比
  const 复制 = useSameCustomerCopy(读同客户上一条, customerId, 内容, open && !record?.id);
  const 同因 = !没通短 && !!意义话 && !record?.id && 拦与状态同因(内容, type, 判定, 附件of(附件们), record?.title, 复制);
  const 状态条 = !没通短 && !record?.id && 首条状态条要出(内容, type, 附件of(附件们)) ? <首条状态条 内容={内容} 类型={type} 判定={判定} 附件={附件of(附件们)} 并存={!!意义话 && !同因} 同因拦={同因} 复制={复制} /> : null;
  // K-03：新建沟通挂了附件（录音 / 聊天记录文件 / 截图）文字可空；没挂附件仍必填；服务端 saveFollowUp 同口径
  const 内容可空 = !record?.id && (附件们.some((f) => !是原文件(f)) || !!录音.id) && !不算沟通的类型.includes(type); const 内容缺话 = 附件们.some(是原文件) ? 只有原文话 : "请填写沟通内容";
  const 内容提示 = 意义话 || 状态条 ? <>{意义话 && !同因 && <MeaningNote 话={意义话} />}{状态条}</> : undefined;
  const showDuration = type === "PHONE" || type === "MEETING";
  const showDue = type === "TASK" || type === "REMIND";
  const showAi = aiEnabled && !record?.id;
  /** 「更多」显不显示：人点开了，或 AI 速记框里有字 / 解析过 */
  const 更多显示 = 更多开 ?? (!!aiText.trim() || !!解析);
  /**
   * 整行（箭头 + 文字 + 红字提示）都是一个按钮（11-04 用户：「点击下三角并不能打开折叠……把符号也包含进去」）。
   * 「更多」常贴在弹窗底部（1366×768 这类矮屏），展开的内容落在可视区下面，看着像没反应：展开后把它滚进来
   */
  function 切更多() {
    const 开 = !更多显示;
    set更多开(开);
    if (!开) return;
    requestAnimationFrame(() => {
      更多区.current?.scrollIntoView({ block: "nearest", behavior: 滚法() });
    });
  }
  /** 挑人模式下还没挑：AI 解析要知道是谁（认联系人、商机），先不让点 */
  const 还没挑 = !customerId;
  const suggestions = [
    extras?.followStatusSuggestion ? `跟进状态 → ${statusLabel(b, extras.followStatusSuggestion)}` : null,
    extras?.decisionStatusSuggestion ? `决策状态 → ${statusLabel(b, extras.decisionStatusSuggestion)}` : null,
  ].filter(Boolean);

  /**
   * 没有能记的在推项目（11-17 沟通必须挂项目）：「关联项目」那一格换成一句提示 + 「新建项目」（我不能建就说找负责人）。
   * 记待办 / 提醒不用挂项目，照常能存
   */
  const 没项目块 = (
    <Form.Item label="关联项目">
      <div className="fu-np" role="note">
        <span className="fu-np-note">{没项目说法}</span>
        {新建项目 && customerId && <QuickNurture customerId={customerId} on建好={建好了} />}
        {新建项目 ? (
          <Button size="small" type="primary" ghost onClick={新建项目}>新建项目</Button>
        ) : 新建项目 === null && 没项目说法 === 沟通没项目话 ? (
          <span className="fu-np-ask">{请负责人建项目话}</span>
        ) : null}
      </div>
    </Form.Item>
  );

  /** 「关联项目」那一格。成交过、没有在推项目（T-0763）：售后下拉下面也能一键建；记售后回访时不摆 */
  const 可一键 = !!新建项目 && !!customerId && projects?.length === 0 && !只记售后;
  const 项目格 = 没项目 ? 没项目块 : (
    <Form.Item name="projectId" label="关联项目" rules={[{ required: true, message: "请选择关联项目" }]}
      extra={刚建 ? 建好话(刚建) : 可一键 ? <div className="fu-np"><QuickNurture customerId={customerId} on建好={建好了} /></div> : undefined}>
      <Select placeholder={售后项目?.length ? 项目占位 : (projects?.length ?? 0) > 1 ? "有几个在推项目，选一个" : "选择项目"} options={项目选项} />
    </Form.Item>
  );

  /** 沟通方式：企业版列字典里的沟通方式，类型跟着推（FollowMethodSelect）；别的版本就是类型下拉 */
  const 方式格 = (
    <>
      <Form.Item name="type" hidden rules={[{ required: true }]}><Input /></Form.Item>
      <Form.Item name="method" hidden><Input /></Form.Item>
      <Form.Item label="沟通方式" required>
        <FollowMethodSelect
          aria-label="沟通方式" 没存上={{ 话: 拒.总错, customerId: 给定客户 ?? form.getFieldValue("customerId"), projectId: form.getFieldValue("projectId") }}
          type={type ?? "PHONE"}
          method={method}
          类型们={跟进类型们(外贸精简(b)).filter((t) => !只读 || (t.value !== "TASK" && t.value !== "REMIND"))}
          onChange={(v) => { form.setFieldsValue(v); 人改过类型.current = true; 改了收错(); 记改(); }}
        />
      </Form.Item>
    </>
  );
  /** 发起主体（企业版，11-01 客户答复 #2）：新记的必填、默认「我方发起」；改老记录原来没填的不逼着补。任务、提醒没有这一格 */
  const 主体格 = 主体们 && type !== "TASK" && type !== "REMIND" ? (
    <Form.Item name="initiator" label="发起主体" rules={[{ required: !record?.id || !!record.initiator, message: "请选择发起主体" }]}>
      <InitiatorSelect 们={主体们} />
    </Form.Item>
  ) : null;
  /** AI 速记那一块：项目模式收进「更多」，别的时候照旧在最上面 */
  const AI块 = showAi && (
  <div className="follow-ai" style={{ marginBottom: 8 }}>
    <Input.TextArea
      value={aiText}
      onChange={(e) => { setAiText(e.target.value); 记改(); }}
      autoSize={{ minRows: 2, maxRows: 6 }}
      maxLength={5000}
      placeholder={'跟进速记：把沟通过程随手倒出来，或直接粘贴微信聊天记录，AI 帮你填表。\n如："刚和周总通了 20 分钟电话，他担心交期，想先小批量试一单，下周三再约他聊报价"'}
    />
    <div style={{ marginTop: 8, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
      {解析 ? (
        <div style={{ flex: 1, minWidth: 0, marginRight: 12 }}>
          <AiWait 在做="从这段话里认出沟通方式、结果和下次时间" 起={解析.起} 结果={解析.结果} 出错={解析.出错} />
        </div>
      ) : (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {还没挑 ? `先挑一位${b.customer}，AI 才认得出他的联系人和商机` : "解析结果只是预填，核对无误再保存"}
        </Typography.Text>
      )}
      {/* 跑着时不转圈：在做什么、过了几秒，左边那一行已经说了。按钮只负责「现在不能再点」 */}
      <Button size="small" type="primary" ghost icon={<ThunderboltOutlined />} disabled={aiLoading || 还没挑 || AI已用完} onClick={onAiParse}>
        {解析?.结果 ? "重新解析" : "AI 解析填表"}
        <AiCost />
      </Button>
    </div>
    {速记错 && <div role="alert" className="csq-err">{速记错}</div>}
    {AI已用完 && <AiRemaining />}{要须知 && !record?.id && !停下看 && <div className="frec-slot" hidden={type === "TASK" || type === "REMIND"}><FollowRecBox 选到={录时.选到} projectId={projectId ?? null} 项目名={projects?.find((x) => x.id === projectId)?.name ?? ""} 纪要={录音.纪要} 录音id={录音.id} 带={录音.带} 选录音={(x) => { 录音.选(x); if (守.暂存了) 记改(); }} 内容={内容 ?? ""} 不能录={售后模式 ? "售后回访要录音、贴纪要，请到项目里记" : null}
      填={(文) => { form.setFieldsValue({ content: 并内容(form.getFieldValue("content") ?? "", 文), ...(form.getFieldValue("下一步")?.trim() ? {} : { 下一步: 纪要下一步(文) }) }); if (录音.开完了()) 记改(); }} /></div>}</div>
  );

  return (
    <Modal
      {...守.弹窗}
      // 存上了（对勾还在放 / 停下来让人看没成的那块）：Esc / X / 取消 也当「知道了」，照样交给页面刷新
      onCancel={关或收尾}
      open={open}
      title={record?.id ? "编辑沟通记录" : 只记售后 ? "记售后回访" : "新建沟通"}
      footer={停下看 ? [
        <Button key="知道了" type="primary" onClick={做收尾}>知道了</Button>,
      ] : [
        !是缺手机号(拒.总错) && 拒.总错行, 问联系人.框,
        <Button key="取消" onClick={关或收尾}>取消</Button>, 跳过 && <Button key="跳过" loading={跳着} onClick={跳过}>先不填，下一位</Button>,
        <SaveButton key="存" 做={保存} disabled={须知问着 || !!不能改} title={不能改 ?? undefined} 已保存={成了字} 成了={存成了} 收错={收错} 原因在别处={(因) => 是没填好话(因) || 因 === 锁话.current || 拒.原因在别处(因)}>保存</SaveButton>,
      ]}
      width={640}
      destroyOnHidden
    >
      {/* AI 速记块放在 Form 里面（它不是字段）：挑人那一格是 Form.Item，得在它上面、仍是第一格 */}
      {抬头}{守.提示}
      <Form form={form} disabled={问联系人.忙 || 沟通.欠着 || undefined} layout="vertical" style={{ marginTop: 8 }} onValuesChange={(changed) => { if ("type" in changed) 人改过类型.current = true; 改了收错(); 记改(); }}>
        {挑人 && <CustomerPick 预选={预选客户} 近况={近况} on近况={换人} 不提计划={Boolean(收口计划)} />}
        {!收起 && AI块}
        {收起 ? (
          /*
            F-跟进-06（项目模式）：主区只摆关联项目、沟通方式、发起主体（11-01 答复 #2 挪出来）、沟通内容、卡点、下一步、下一步时间、截图录音；
            状态、发生时间、标题、联系人、时长、参与人、AI 收进默认折叠的「更多」。
            折起来只是不显示（Form.Item 照样挂着），校验一个不少；没过的格子在「更多」里就自动展开
          */
          <Row gutter={16}>
            {projects ? !record?.id && (
              <Col span={24}>
                {/*
                  10-26 白板：「沟通跟进记录必须选项目当前阶段」。有在推项目就必选、不能清空；几个时不预选（11-17 不猜）；
                  一个能记的在推项目都没有：沟通记不了，说先建项目、给「新建项目」（11-17 沟通必须挂项目，取代 P-界面-35）
                */}
                {项目格}
              </Col>
            ) : <Col span={24}>
              <Form.Item name="opportunityId" label="关联商机">
                <Select
                  allowClear
                  placeholder="选择商机"
                  options={商机项}
                />
              </Form.Item>
            </Col>}
            {/* 11-01 客户答复 #2：沟通方式、发起主体都必填、摆在表面，不收进「更多」 */}
            <Col span={主体格 ? 12 : 24}>{方式格}</Col>
            {主体格 && <Col span={12}>{主体格}</Col>}
            {/* 售后回访（11-25）：方式照选，下面一行锁着的「售后回访」标（不用另勾）；手机上同样在方式那一行下面 */}
            {售后模式 && (
              <Col span={24} className="fu-as-row">
                <Space size={8} wrap><AfterSaleLockTag /><Typography.Text type="secondary" className="as-note">交付结清的项目只能记售后回访，项目和客户状态都不变</Typography.Text></Space>
              </Col>
            )}
            <Col span={24}>
              <Form.Item name="content" className="draft-tag-item" label={<>沟通内容{守.标}</>} rules={内容可空 ? [] : [requiredText(内容缺话)]} extra={内容提示}>
                <HandoverTextArea caretRef={内容光标Ref} rows={4} placeholder="记录沟通要点、客户反馈、下一步动作…" />
              </Form.Item>
            </Col>
            {须知?.卡点默认 && !售后模式 && (
              <Col span={24}>
                <卡点格 默认={须知.卡点默认} 原因们={须知.卡点原因们 ?? []} 值={卡点} on改={(x) => { set卡点(x); 改了收错(); 记改(); }} />
              </Col>
            )}
            {/* 组员记（11-19 客户答复，原审核 11-18 权限 P1-11）：下一步是负责人的格，不摆下一步计划、下一步时间 */}
            {/* 售后回访：不摆下一步，换成「下次回访（选填）」= 顺手排一条「售后回访 · 项目名」的跟进计划（只读的客户不给排计划，同 saveFollowUp） */}
            {售后模式 && !只读 && (
              <Col span={24}>
                <Form.Item name="下次回访" preserve={false} label="下次回访（选填）" extra="选了会排一条跟进计划，到时候在计划里点完成">
                  <DatePicker aria-label="下次回访" className="fu-as-date" disabledDate={(x) => x.isBefore(dayjs(), "day")} />
                </Form.Item>
              </Col>
            )}
            {!须知.组员记 && !售后模式 && (<>
            <Col span={24}>
              <Form.Item name="下一步" preserve={false} label="下一步计划" rules={[requiredText("请写下一步计划")]}>
                <Input maxLength={下一步文字上限} showCount placeholder="比如：周五前发报价单给对方采购" />
              </Form.Item>
            </Col>
            <Col span={24}>
              <Form.Item
                label="下一步时间"
                required={须知.要下一步}
                extra={预演 ? (
                  <span style={{ color: 回公海颜色[回公海文案(预演).级别] }}>记完这条 → 回收日变为 {dayjs(预演).format("MM-DD")}</span>
                ) : 须知.要下一步 ? "那天过完还没有新的沟通，项目会回公海" : "可不填"}
              >
                <Form.Item name="下一步时间" preserve={false} noStyle rules={须知.要下一步 ? [{ required: true, message: "请填下一步时间" }] : []}>
                  <DatePicker aria-label="下一步时间" style={{ width: 200 }} format="YYYY-MM-DD HH:mm" disabledTime={禁已过钟点} showTime={{ format: "HH:mm", minuteStep: 5, showSecond: false, defaultValue: 默认钟点的(dayjs()) }} disabledDate={(x) => x.isBefore(dayjs(), "day")} />
                </Form.Item>
                <span style={{ marginLeft: 8 }}>
                  <QuickDays
                    选中={(天) => 下一步时刻?.isSame(默认钟点的(dayjs().add(天, "day")), "day") ?? false}
                    点={(天) => { form.setFieldsValue({ 下一步时间: 默认钟点的(dayjs().add(天, "day")) }); void form.validateFields(["下一步时间"]).catch(() => {}); 改了收错(); 记改(); }}
                  />
                </span>
                {/* 原约只认当前项目自己的回话：等回话时摆的是上一个项目的 */}
                <原约提示 原={须知r ? 须知.原约 : null} 值={下一步时刻?.format("YYYY-MM-DD HH:mm") ?? null} 沿用={(原) => { 沿用过.记下(原); form.setFieldsValue({ 下一步时间: dayjs(原) }); 改了收错(); 记改(); }} />
              </Form.Item>
            </Col>
            </>)}
            {顺.须知 && <Col span={24} className="nr-col"><NoReachField 顺={顺} /></Col>}
            <Col span={24}>
              <Form.Item label="截图 / 录音" extra="可不传，保存后挂在这条沟通上；也可以直接粘贴截图">
                <选沟通附件 文件们={附件们} on改={(x) => { set附件们(x); 改了收错(); 记改(); if (form.getFieldError("content").length) window.setTimeout(() => void form.validateFields(["content"]).catch(() => {}), 0); }} />
              </Form.Item>
            </Col>
            <Col span={24} style={{ marginBottom: 12 }}>
              <Button type="link" size="small" className="follow-more-toggle" icon={<DownOutlined rotate={更多显示 ? 180 : 0} />} aria-expanded={更多显示} onClick={切更多}>
                <span>
                  更多：发生时间、状态、标题、联系人{showAi ? "、AI 速记" : ""}
                </span>
              </Button>
            </Col>
            <Col span={24} style={更多显示 ? undefined : { display: "none" }}>
              <div className="follow-more" ref={更多区} style={{ marginBottom: 12 }}>
                {AI块}
                <Row gutter={16}>
                  <Col span={12}>
                    <Form.Item name="status" label="状态">
                      <Select options={FOLLOW_RECORD_STATUSES.map((s) => ({ value: s, label: s }))} />
                    </Form.Item>
                  </Col>
                  <Col span={12}>
                    <Form.Item name="occurredAt" label="发生时间" rules={[{ required: true }]} extra={录时.提示}>
                      <DatePicker showTime maxDate={dayjs().endOf("day")} format="YYYY-MM-DD HH:mm" style={{ width: "100%" }} />
                    </Form.Item>
                  </Col>

                  <Col span={24}>
                    {/* 选填：时间线上已有跟进类型，标题只在需要一句话概括时才有意义 */}
                    <Form.Item name="title" label="标题" extra={标题说明} rules={[同号标题规则]}>
                      <Input placeholder="如：与周总沟通试单与报价" disabled={改的是同号留痕} />
                    </Form.Item>
                  </Col>

                  <Col span={12}>
                    <Form.Item name="contactId" label="对接联系人">
                      <Select
                        allowClear
                        placeholder="选择联系人"
                        options={联系人项}
                      />
                    </Form.Item>
                  </Col>

                  {showDuration && (
                    <Col span={12}>
                      <Form.Item name="durationMinutes" label="时长（分钟）">
                        <InputNumber min={0} max={600} style={{ width: "100%" }} placeholder="如 18" />
                      </Form.Item>
                    </Col>
                  )}
                  {showDue && (
                    <Col span={12}>
                      <Form.Item
                        name="dueAt"
                        label={type === "TASK" ? "截止时间" : "提醒时间"}
                        extra={record?.id ? undefined : 创建过期待办 ? "这个时间已过期，创建的待办会立即进入到期清单" : dueHasTime ? "填了会同时加进待办，到点提醒" : "仅日期会进入当天待办，不弹定时提醒"}
                      >
                        <DatePicker showTime={dueHasTime} format={dueHasTime ? "YYYY-MM-DD HH:mm" : "YYYY-MM-DD"} style={{ width: "100%" }} />
                      </Form.Item>
                    </Col>
                  )}
                  {showDue && <Col span={24}><Form.Item name="dueHasTime" valuePropName="checked"><Checkbox>指定钟点并到点提醒</Checkbox></Form.Item>{record?.dueAt && record.dueHasTime == null && !isCalendarDate(record.dueAt) && <Typography.Paragraph type="secondary">旧记录未保存是否选了钟点；只改其他内容会保留原提醒方式，请核对后重新选择日期或钟点。</Typography.Paragraph>}</Col>}
                  {创建过期待办 && <Col span={24}><Form.Item name="确认过期待办" preserve={false} valuePropName="checked" rules={[{ validator: (_, v) => v === true ? Promise.resolve() : Promise.reject(new Error("请确认创建过期待办，或修改提醒时间/状态")) }]}><Checkbox>我确认仍要创建过期待办</Checkbox></Form.Item></Col>}
                  {type === "MEETING" && (
                    <Col span={12}>
                      <Form.Item name="participants" label="参与人" tooltip="多人用逗号分隔">
                        <Input placeholder="周总, 小李" />
                      </Form.Item>
                    </Col>
                  )}
                </Row>
              </div>
            </Col>
          </Row>
        ) : (
          <Row gutter={16}>
            {/* 企业版多一格发起主体（11-01）：四格两行，不挤成一行 */}
            <Col span={主体格 ? 12 : 8}>{方式格}</Col>
            {主体格 && <Col span={12}>{主体格}</Col>}
            <Col span={主体格 ? 12 : 8}>
              <Form.Item name="status" label="状态">
                <Select options={FOLLOW_RECORD_STATUSES.map((s) => ({ value: s, label: s }))} />
              </Form.Item>
            </Col>
            <Col span={主体格 ? 12 : 8}>
              <Form.Item name="occurredAt" label="发生时间" rules={[{ required: true }]} extra={录时.提示}>
                <DatePicker showTime maxDate={dayjs().endOf("day")} format="YYYY-MM-DD HH:mm" style={{ width: "100%" }} />
              </Form.Item>
            </Col>

            <Col span={24}>
              {/* 选填：时间线上已有跟进类型，标题只在需要一句话概括时才有意义 */}
              <Form.Item name="title" label="标题" extra={标题说明} rules={[同号标题规则]}>
                <Input placeholder="如：与周总沟通试单与报价" disabled={改的是同号留痕} />
              </Form.Item>
            </Col>
            <Col span={24}>
              <Form.Item name="content" className="draft-tag-item" label={<>沟通内容{守.标}</>} rules={内容可空 ? [] : [requiredText(内容缺话)]} extra={内容提示}>
                <HandoverTextArea caretRef={内容光标Ref} rows={4} placeholder="记录沟通要点、客户反馈、下一步动作…" />
              </Form.Item>
            </Col>

            <Col span={12}>
              <Form.Item name="contactId" label="对接联系人">
                <Select
                  allowClear
                  placeholder="选择联系人"
                  options={联系人项}
                />
              </Form.Item>
            </Col>
            {projects ? !record?.id && (
              <Col span={没项目 ? 24 : 12}>
                {项目格}
              </Col>
            ) : <Col span={12}>
              <Form.Item name="opportunityId" label="关联商机">
                <Select
                  allowClear
                  placeholder="选择商机"
                  options={商机项}
                />
              </Form.Item>
            </Col>}

            {showDuration && (
              <Col span={12}>
                <Form.Item name="durationMinutes" label="时长（分钟）">
                  <InputNumber min={0} max={600} style={{ width: "100%" }} placeholder="如 18" />
                </Form.Item>
              </Col>
            )}
            {showDue && (
              <Col span={12}>
                <Form.Item
                  name="dueAt"
                  label={type === "TASK" ? "截止时间" : "提醒时间"}
                  extra={record?.id ? undefined : 创建过期待办 ? "这个时间已过期，创建的待办会立即进入到期清单" : dueHasTime ? "填了会同时加进待办，到点提醒" : "仅日期会进入当天待办，不弹定时提醒"}
                >
                  <DatePicker showTime={dueHasTime} format={dueHasTime ? "YYYY-MM-DD HH:mm" : "YYYY-MM-DD"} style={{ width: "100%" }} />
                </Form.Item>
              </Col>
            )}
            {showDue && <Col span={24}><Form.Item name="dueHasTime" valuePropName="checked"><Checkbox>指定钟点并到点提醒</Checkbox></Form.Item>{record?.dueAt && record.dueHasTime == null && !isCalendarDate(record.dueAt) && <Typography.Paragraph type="secondary">旧记录未保存是否选了钟点；只改其他内容会保留原提醒方式，请核对后重新选择日期或钟点。</Typography.Paragraph>}</Col>}
            {创建过期待办 && <Col span={24}><Form.Item name="确认过期待办" preserve={false} valuePropName="checked" rules={[{ validator: (_, v) => v === true ? Promise.resolve() : Promise.reject(new Error("请确认创建过期待办，或修改提醒时间/状态")) }]}><Checkbox>我确认仍要创建过期待办</Checkbox></Form.Item></Col>}
            {type === "MEETING" && (
              <Col span={12}>
                <Form.Item name="participants" label="参与人" tooltip="多人用逗号分隔">
                  <Input placeholder="周总, 小李" />
                </Form.Item>
              </Col>
            )}
            {!record?.id && !只读 && !projects && 要挂项目的类型(type) && (
              <Col span={24}><顺排下次跟进 form={form} 选={顺排选值} 改了={() => { 改了收错(); 记改(); }} /></Col>
            )}
          </Row>
        )}
      </Form>
      {不能改 && <div role="alert" className="csq-err">{不能改}</div>}

      {!record?.id && !只读 && 收口计划 && (
        <div style={{ borderTop: "1px dashed var(--line-soft)", paddingTop: 12, marginTop: 4 }}>
          <Checkbox checked={收口} onChange={(e) => set收口(e.target.checked)}>
            同时完成计划「{收口计划.subject}」
            <Typography.Text type="secondary" style={{ fontSize: 13 }}>（原定 {fmtDateTime(收口计划.plannedAt)}）</Typography.Text>
          </Checkbox>
        </div>
      )}

      {extras && !record?.id && !只读 && (extras.tasks.length > 0 || extras.plan || suggestions.length > 0) && (
        <div style={{ borderTop: "1px dashed var(--line-soft)", paddingTop: 12, marginTop: 4 }}>
          <Space orientation="vertical" size={6} style={{ width: "100%" }}>
            {extras.tasks.map((t, i) => (
              <Checkbox
                key={i}
                checked={t.checked}
                onChange={(e) =>
                  setExtras({
                    ...extras,
                    tasks: extras.tasks.map((x, j) => (j === i ? { ...x, checked: e.target.checked } : x)),
                  })
                }
              >
                同时创建待办：{t.title}
                {t.dueAt ? `（截止 ${fmtDateTime(t.dueAt)}）` : ""}
              </Checkbox>
            ))}
            {extras.plan && (
              <AI计划行 plan={extras.plan} 手排了={顺排选值 != null} onChange={(v) => setExtras({ ...extras, plan: { ...extras.plan!, checked: v } })} />
            )}
            {suggestions.length > 0 && (
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                AI 建议：{suggestions.join("；")}（如认可，保存后可点{b.customer}档案页顶部的对应状态标签修改）
              </Typography.Text>
            )}
          </Space>
        </div>
      )}
      {存后 && (
        <div className="fu-said">
          {存后.map((x) => (
            <div key={x.话} role={x.错 ? "alert" : "status"} className={x.错 ? "csq-err" : "rec-plan-said"}>{x.话}</div>
          ))}
        </div>
      )}
    </Modal>
  );
}
