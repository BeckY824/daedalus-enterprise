"use client";

import DatePicker from "@/components/BusinessDatePicker";
import { 短沟通话of } from "@/lib/biz-core/tri-state-quota";
import { 提醒未计入 } from "@/components/NotCountedTag";
import FollowMeaningLine from "@/components/FollowMeaningLine";
import { useFollowJudge } from "@/components/useFollowJudge";
import { useSameCustomerCopy } from "@/components/useSameCustomerCopy";
import { 请画像建议 } from "@/lib/profile-suggest-event";
import { 自动推进话of } from "@/lib/project-core/auto-advance-text";
import { useEffect, useRef, useState } from "react";
import { Modal, Input, Segmented, Button, Space, Typography, Select, App } from "antd";
import SaveButton from "@/components/SaveButton";
import { showUndo } from "@/components/UndoBar";
import type { Dayjs } from "dayjs";
import { dayjs } from "@/lib/utils";
import { 跟进类型们, FOLLOW_TYPE_MAP } from "@/lib/constants";
import FollowMethodSelect, { useHabitDefault } from "@/components/FollowMethodSelect";
import { 对得上的方式 } from "@/lib/follow-method";
import { useBusiness } from "@/lib/business-client";
import { 外贸精简 } from "@/lib/business-config";
import { hasVisibleText, 没填好话, 是没填好话 } from "@/lib/form-validation"; import { 是缺手机号 } from "@/lib/biz-core/wa-need-phone-text";
import { saveFollowUp, savePlan, 撤销记一笔 } from "@/actions/customer-detail-actions"; import { 沟通可选项目, 读同客户上一条 } from "@/actions/follow-pick-actions";
import FollowContactAsk, { useContactAsk } from "@/components/FollowContactAsk"; import { 读联系人闸 } from "@/lib/enterprise/follow-contact-actions";
import { 已记进程话 } from "@/lib/biz-core/follow-contact-gate-words";
import { 聚焦首项 } from "@/lib/modal-focus";
import { useFormGuard } from "@/components/form-guard";
import { 动作出错话 } from "@/lib/stale-deploy";
import { 给人看的错 } from "@/lib/action-error";
import { 售后回访主题 } from "@/lib/project-core/follow-needs-project-text";
import QuickNurture, { 建好话, type 建好的培育 } from "@/components/QuickNurture";
import AfterSaleLockTag from "@/components/AfterSaleLockTag";
import { 真回车 } from "@/lib/enter-key";

/**
 * 完成一条跟进计划时弹的小框（2026-10-16 外贸基础，总控：「方式 + 一句话 + 下次时间（默认 7 天后），保留『跳过，直接完成』。不做节奏标签」）。
 *
 * 外贸最常见的一串动作是「做完 → 记一下 → 排下次」。原来点完成只弹「撤销 / 排下一次」，跟进要另开表单记，
 * 多半就没记；下一次什么时候也常常没排。现在三件事一个框做完：
 *   保存并完成 = 记一条已完成的跟进 + 完成这条计划 + （选了的话）排下一次，一个事务（saveFollowUp 的「附带」）
 *   跳过，直接完成 = 交回页面，和原来一样只把计划勾掉
 * 企业版沟通必须挂项目（11-17）：客户有我能记的在推项目就照常顺带记一笔（一个自动挂、几个要选）；
 * 没有就只把计划标为完成、不另记沟通（框里写明，「完成计划」= 跳过那条路）；能建的人可以点「建一个培育项目」建好接着记（T-0763）
 * 售后回访（11-25，E-283，方案第十节第 15 条）：「下次回访」计划（FollowPlan.afterSaleProjectId）完成时默认选中那个交付结清项目、锁着「售后回访」标，
 * 记的这笔带 售后回访 挂在它身上（客户另有一个在推项目也不挂错）；那个项目已核不过（撤回交付结清 / 客户进公海 / 我记不了）退回普通选法、提示一句。
 * 普通计划照旧：一个在推项目自动挂、几个要选；没有在推、只有我能记售后回访的交付结清项目时，列出来让人选（不自动挂、不再只完成）
 */

export type 要完成的计划 = {
  id: string; subject: string; method: string; customerId: string; customerName?: string;
  /** 档案里填了 WhatsApp 号（2026-10-17 PR26 手测）：方式默认 WhatsApp，见 默认完成类型 */
  有WhatsApp?: boolean;
};

/** 计划上写的方式 → 跟进类型。对不上的：外贸当 WhatsApp，别的当电话 */
export function 方式到类型(method: string | null | undefined, 外贸: boolean): string {
  const m = String(method ?? "").trim();
  const 按名 = Object.values(FOLLOW_TYPE_MAP).find((t) => t.label === m || t.value === m.toUpperCase());
  if (按名 && 按名.value !== "TASK" && 按名.value !== "REMIND") return 按名.value;
  if (/whats\s*app/i.test(m)) return "WHATSAPP";
  if (/微信/.test(m)) return "WECHAT"; // 企业微信也算（2026-10-19 加微信沟通）
  if (/短信|消息/.test(m)) return "SMS";
  if (/邮件|mail/i.test(m)) return "EMAIL";
  if (/电话|call/i.test(m)) return "PHONE";
  if (/会议|视频|zoom|teams/i.test(m)) return "MEETING";
  if (/拜访|见面|上门/.test(m)) return "VISIT";
  return 外贸 ? "WHATSAPP" : "PHONE";
}

/**
 * 小框打开时「方式」那一格（2026-10-17 PR26 手测：电脑上有 WhatsApp 号的客户也该默认 WhatsApp，和手机上一样）。
 * 计划上的方式空着、或者是「电话沟通」——那是建计划时的老默认，多半没人挑过——而客户有 WhatsApp 号：WhatsApp。
 * 计划上明明白白写了别的（邮件、拜访……）照它的
 */
export function 默认完成类型(method: string | null | undefined, 外贸: boolean, 有WhatsApp = false): string {
  const m = String(method ?? "").trim();
  if (有WhatsApp && (!m || m === "电话沟通")) return "WHATSAPP";
  return 方式到类型(m, 外贸);
}

/** 下次那条计划的主题：和手机上一样，取这次那句话的第一句 */
export function 下次主题(内容: string): string {
  const 首句 = 内容.trim().split(/[，。！？,.!?\n]/)[0].slice(0, 20);
  return 首句 ? `接着跟进：${首句}` : "接着跟进";
}

type 下次 = "none" | "3" | "7" | "pick";

/** 提示：这笔不算有效沟通之类的轻提示（C12），框里已就地说过一遍；页面想留着说就接它 */
export type 记完了 = { kind: "saved"; next: string | null; 跟进id: string; 下次计划id: string | null; 提示?: string };

/**
 * 「保存并完成」之后的提示，带「撤销」（2026-10-17 PR26 手测：「跳过，直接完成」有撤销，这边没有，
 * 点错了只能去时间线删跟进、计划页删计划）。撤销 = 删掉刚记的那笔和刚排的下一条、计划回到待办（撤销记一笔）。
 * 记录页和计划页共用；撤销成了由页面自己刷新
 */
export function 提示记完了(
  plan: Pick<要完成的计划, "id" | "subject" | "customerId">,
  r: 记完了,
  撤销完了: () => void,
) {
  // 顶部撤销条（原型 g.undo），不弹顶部提示；撤销没成由撤销条自己写「撤销不了：原因」
  showUndo({
    话: r.next ? `已记一笔，「${plan.subject}」完成；下次 ${dayjs(r.next).format("M 月 D 日")}` : `已记一笔，「${plan.subject}」完成`,
    撤销: async () => {
      const u = await 撤销记一笔({ customerId: plan.customerId, 跟进id: r.跟进id, 计划id: plan.id, 下次计划id: r.下次计划id })
        .catch((出错) => ({ ok: false as const, error: 给人看的错(出错, "没撤销成，请稍后重试") }));
      if (u.ok) 撤销完了();
      return u;
    },
  });
}

type 框参数 = {
  /** 有值就开着 */
  plan: 要完成的计划 | null;
  onClose: () => void;
  /**
   * saved = 记了一笔、计划已在服务端一起完成（next 是排的下一次，YYYY-MM-DD，没排为 null；
   *   跟进id / 下次计划id 给提示条上的「撤销」用，见 提示记完了）；
   * skip = 人点了「跳过，直接完成」，由页面走原来那一下完成（计划页先原地打勾再存，留位不变）
   */
  onDone: (r: 记完了 | { kind: "skip"; 下次计划id?: string }) => void;
};

/** 每换一条计划整个框重新挂一次（key = 计划 id），框里的格子从这条计划的方式起头，不带上一条的残留 */
export default function CompletePlanModal(p: 框参数) {
  return p.plan ? <CompletePlanDialog key={p.plan.id} {...p} plan={p.plan} /> : null;
}

function CompletePlanDialog({ plan, onClose, onDone }: 框参数 & { plan: 要完成的计划 }) {
  const b = useBusiness();
  const { message } = App.useApp();
  const 外贸 = 外贸精简(b);
  const [类型, set类型] = useState(() => 默认完成类型(plan.method, 外贸, plan.有WhatsApp));
  // 企业版沟通方式（10-31）：计划上写的正好是字典里的一种、又对得上类型就先选它
  const [方式, set方式] = useState<string | null>(() => 对得上的方式(类型, plan.method) ?? null);
  // 计划自己没写方式：按个人习惯默认（11-18，同记沟通框）；计划写了方式的以计划为准，人改过的不盖
  const 人改了方式 = useHabitDefault(!String(plan.method ?? "").trim(), (x) => { set类型(x.type); set方式(x.method); });
  const [字, set字] = useState("");
  /** 无意义沟通（F-052）：「这次聊了什么」下面边写边说一行，判为无意义的服务端（saveFollowUp）不存 */
  const [没存上, set没存上] = useState<string | null>(null);
  const 判定 = useFollowJudge();
  // E-843：状态条与固化逐字一致——打开问一次同客户上一条，之后本地比
  const 复制 = useSameCustomerCopy(读同客户上一条, plan.customerId, 字);
  const [下次, set下次] = useState<下次>("7");
  const [日子, set日子] = useState<Dayjs | null>(() => dayjs().add(7, "day"));
  const [忙, set忙] = useState(false);
  // 点外面不关；写了那一句再按 Esc / X 先问一句（2026-10-19 客户反馈，components/form-guard.tsx）。
  // 那一句留草稿（复盘第 1 类，25C）：按这条计划分，刷新、发版后再点「完成」带回；记上了、跳过了就删。方式、下次不进草稿
  const 守 = useFormGuard({
    open: true,
    关: onClose,
    草稿键: `完成计划:${plan.id}`,
    额外: { 取: () => ({ 字 }), 放: (v) => { if (typeof v.字 === "string") set字(v.字); } },
    填过: () => hasVisibleText(字),
    忙,
    afterOpenChange: 聚焦首项,
  });

  /** 企业版这位客户我能挂沟通的在推项目：undefined = 还在问；null = 不是企业版（照旧不挂） */
  const [项目们, set项目们] = useState<{ id: string; name: string }[] | null | undefined>(undefined);
  /** 售后回访（11-25）：我能记售后回访的交付结清项目；计划售后项目 = 这条计划是给哪个交付结清项目排的（还能记）；失效 = 排的那个已核不过 */
  const [售后们, set售后们] = useState<{ id: string; name: string }[]>([]);
  const [计划售后, set计划售后] = useState<string | null>(null);
  const [售后失效, set售后失效] = useState(false);
  const [项目, set项目] = useState<string | null>(null);
  /** 点「建一个培育项目」建好的（T-0763）：框里换成照常记一笔 */
  const [刚建, set刚建] = useState<建好的培育 | null>(null);
  /** 已经存上了、在等对勾放完：「跳过」不能再点（不然又完成一次） */
  const [已存, set已存] = useState(false);
  useEffect(() => {
    let 作废 = false;
    沟通可选项目(plan.customerId, plan.id).then(
      (r) => {
        if (作废) return;
        set项目们(r.ok ? r.项目们 : null);
        if (!r.ok) return;
        set售后们(r.售后 ?? []);
        set售后失效(r.售后计划失效 === true);
        if (r.计划售后项目) { set计划售后(r.计划售后项目); set项目(r.计划售后项目); }
      },
      () => { if (!作废) set项目们(null); },
    );
    return () => { 作废 = true; };
  }, [plan.customerId, plan.id]);
  /** 没有能挂的在推项目、也没有能记售后回访的交付结清项目：只标完成，不另记沟通 */
  const 只完成 = Array.isArray(项目们) && 项目们.length === 0 && 售后们.length === 0;
  /** 成交过、没有在推项目（T-0763）：售后下拉下面也能一键建；这条计划就是排的售后回访时不摆 */
  const 可一键 = Array.isArray(项目们) && 项目们.length === 0 && 售后们.length > 0 && !计划售后 && !已存;
  /** 建好就换成新项目（之前在下拉里选过售后的不算） */
  const 建好了 = (r: 建好的培育) => { set刚建(r); set项目们(r.项目们); set项目(null); };
  /** 一个在推项目自动挂（下次回访计划除外：默认选它排的那个交付结清项目）；交付结清的从不自动挂 */
  const 自动挂 = !计划售后 && 项目们 && 项目们.length === 1 ? 项目们[0].id : null;
  const 挂的项目 = 自动挂 ?? 项目;
  const 要选项目 = !!项目们 && !自动挂 && 项目们.length + 售后们.length > 0;
  const 选的售后 = 售后们.find((x) => x.id === 挂的项目) ?? null;
  const 项目选项: { label: string; value?: string; options?: { value: string; label: string }[] }[] = 售后们.length
    ? [...(项目们?.length ? [{ label: "在推", options: 项目们.map((x) => ({ value: x.id, label: x.name })) }] : []), { label: "已交付结清 · 售后回访", options: 售后们.map((x) => ({ value: x.id, label: x.name })) }]
    : (项目们 ?? []).map((x) => ({ value: x.id, label: x.name }));
  /** 下次那条计划的主题：挂的是交付结清项目 = 下次回访（服务端也会补这个头） */
  const 下次的主题 = (内容: string) => (选的售后 ? `${售后回访主题(选的售后.name)} · ${下次主题(内容)}` : 下次主题(内容));

  const 下次日 = 下次 === "none" ? null : 下次 === "pick" ? 日子?.format("YYYY-MM-DD") ?? null : dayjs().add(Number(下次), "day").format("YYYY-MM-DD");
  const 可存 = 只完成 || (项目们 !== undefined && hasVisibleText(字) && (下次 !== "pick" || !!日子) && (!要选项目 || !!项目));
  /*
    设计语言 E1（D03，同 D4 新建沟通框）：「保存并完成」一直能点（项目还在取的那一下除外）；点了还缺的在各自格子下面报红、
    焦点跳到第一处，* 在标签前。原来键灰着，不说缺什么
  */
  const [试过, set试过] = useState(false);
  const 错们: [格: string, 话: string | null][] = 只完成 || 项目们 === undefined ? [] : [
    ["项目", 要选项目 && !项目 ? "请选一个关联项目" : null],
    ["一句话", !hasVisibleText(字) ? "请写一句这次聊了什么" : null],
    ["下次", 下次 === "pick" && !日子 ? "请选下次跟进的日子" : null],
  ];
  const 格错 = (格: string) => (试过 ? 错们.find(([k]) => k === 格)?.[1] ?? null : null);
  const 错行 = (格: string) => 格错(格) && <div className="fm-err" role="alert">{格错(格)}</div>;
  const 星 = (名: string) => <span className="done-plan-k"><span className="fm-req" aria-hidden>*</span>{名}</span>;

  /** 这笔不算有效沟通（C12）：框里就地说一句（role=status），对勾放完再关框 */
  const [短话, set短话] = useState<string | null>(null);
  const 问 = useContactAsk({ customerId: plan.customerId, projectId: 挂的项目, type: 类型, 取: 读联系人闸 });
  /** 存好了、等对勾放完再交给页面的那一下 */
  const 存好后 = useRef<(() => void) | null>(null);
  const 保存键 = useRef<HTMLSpanElement>(null);
  function 交出去() {
    const f = 存好后.current;
    存好后.current = null;
    f?.();
  }

  /**
   * 保存并完成（原型 g.save）：转圈 → 对勾都在键里；没成原因浮在键上方，框留着可以再点。不弹顶部提示
   */
  async function 保存(contactId?: string): Promise<{ ok: boolean; error?: string }> {
    if (忙) return { ok: false, error: "正在保存，请稍等" };
    if (只完成) {
      // 没有能挂的项目：不记沟通，走「跳过，直接完成」那条路（页面只把计划勾掉）
      存好后.current = () => onDone({ kind: "skip" });
      守.存好了();
      set已存(true);
      return { ok: true };
    }
    if (错们.some(([, 话]) => 话)) {
      set试过(true);
      const 第一处 = 错们.find(([, 话]) => 话)![0];
      window.setTimeout(() => document.querySelector<HTMLElement>(`.done-plan [data-fk="${第一处}"] :is(textarea, input:not([type=hidden]))`)?.focus(), 0);
      return { ok: false, error: 没填好话 };
    }
    if (要选项目 && !项目) return { ok: false, error: "请选一个关联项目" };
    if (!可存) return { ok: false, error: "先写一句这次聊了什么" };
    set忙(true); set没存上(null);
    问.起();
    try {
      const 内容 = 字.trim();
      const r = await saveFollowUp({
        customerId: plan.customerId,
        type: 类型,
        method: 对得上的方式(类型, 方式),
        title: "",
        content: 内容,
        status: "已完成",
        occurredAt: new Date().toISOString(),
        ...(挂的项目 ? { projectId: 挂的项目 } : {}),
        ...(contactId ? { contactId } : {}),
        ...(选的售后 ? { 售后回访: true } : {}),
        附带: {
          tasks: [],
          ...(下次日 ? { plan: { subject: 下次的主题(内容), plannedAt: 下次日, method: 对得上的方式(类型, 方式) ?? FOLLOW_TYPE_MAP[类型]?.label ?? "电话沟通" } } : {}),
          完成计划: plan.id,
        },
      }).catch((出错) => ({ ok: false as const, error: 给人看的错(出错, "没保存上，请稍后重试") }));
      if (!r.ok && 是缺手机号(r.error)) set没存上(r.error);
      问.收(r, contactId);
      if (!r.ok) return { ok: false, error: "error" in r && r.error ? r.error : "没保存上，请稍后重试" };
      请画像建议(r.挂到 ?? "", r.id, true); // 记完补画像（T-1355）
      // 客户三态（C12）：这条不算有效沟通时给一句轻提示（照常保存，不拦）
      // 顺带把名下项目按必填推了一格：和短沟通那句一起说（不悄悄推，11-20）
      const 短 = [短沟通话of(r), 自动推进话of(r)].filter(Boolean).join("；") || undefined;
      提醒未计入(r, undefined, 内容);
      if (短) set短话(短);
      守.存好了();
      set已存(true);
      存好后.current = () => onDone({ kind: "saved", next: 下次日, 跟进id: r.id, 下次计划id: r.下次计划id ?? null, ...(短 ? { 提示: 短 } : {}) });
      return { ok: true };
    } finally {
      set忙(false);
    }
  }

  /** 记成项目进程（T-0727）：不记沟通；人点的是「完成这条计划」，计划照「跳过」那条路勾掉 */
  async function 记了进程() {
    let 话 = 已记进程话;
    let 下次计划id: string | undefined;
    // 框里选好的下次跟进照排（T-0727：记成进程也不许悄悄丢下一步）
    if (下次日) {
      set忙(true);
      const 排 = await savePlan({ customerId: plan.customerId, subject: 下次的主题(字.trim()), plannedAt: 下次日, method: 对得上的方式(类型, 方式) ?? FOLLOW_TYPE_MAP[类型]?.label ?? "电话沟通", tagProjectId: 挂的项目 ?? null, 项目带的: true })
        .catch((出错) => ({ ok: false as const, error: 动作出错话(出错, "请稍后重试") }));
      set忙(false);
      if (排.ok) 下次计划id = 排.id;
      话 = 排.ok ? `${话}；下次计划已排在 ${dayjs(下次日).format("M 月 D 日")}` : `${话}。下次计划没排上：${排.error}`;
      if (!排.ok) message.warning(话);
      else message.success(话);
    } else message.success(话);
    跳过(下次计划id);
  }

  /** 下次计划id = 记成进程时顺手排的那条，撤销完成时要一起撤（当点击回调用时进来的是事件，不认） */
  function 跳过(下次计划id?: unknown) {
    if (忙 || 已存) return;
    守.存好了();
    onDone({ kind: "skip", ...(typeof 下次计划id === "string" ? { 下次计划id } : {}) });
  }

  return (
    <Modal
      open
      title="完成这条计划"
      {...守.弹窗}
      // 存上了、对勾还在放：Esc / X 当「存好了」，照样交给页面（撤销条、刷新）
      onCancel={() => (存好后.current ? 交出去() : 守.要关())}
      destroyOnHidden
      width={480}
      footer={
        <Space>
          {!只完成 && (
            <Button onClick={跳过} disabled={忙 || 已存 || !!问.忙}>
              跳过，直接完成
            </Button>
          )}
          <span ref={保存键}>
            <SaveButton 做={() => 保存()} disabled={项目们 === undefined} 已保存="已完成" 原因在别处={(因) => 是没填好话(因) || 是缺手机号(因)} 成了={交出去}>
              {只完成 ? "完成计划" : "保存并完成"}
            </SaveButton>
          </span>
        </Space>
      }
    >
      {(
        <div className="done-plan" data-testid="complete-plan-modal">
          {守.提示}
          <Typography.Paragraph type="secondary" style={{ marginBottom: 12 }}>
            {plan.customerName ? `${plan.customerName} · ` : ""}「{plan.subject}」做完了，{只完成 ? "标为完成。" : "顺手记一笔。"}
          </Typography.Paragraph>
          {只完成 ? (
            <div role="note" className="done-plan-note fu-np">
              <span>这位客户还没有在推的项目：只把计划标为完成，不另记沟通</span>
              {!已存 && <QuickNurture customerId={plan.customerId} on建好={建好了} />}
            </div>
          ) : <>
          {刚建 && <div role="note" className="done-plan-note">{建好话(刚建)}</div>}
          {售后失效 && <div role="note" className="done-plan-note">这条计划排的售后回访项目已不能记（项目不是交付结清了、客户在公海，或你记不了）：请按普通沟通选项目</div>}
          {项目们 && 项目们.length + 售后们.length > 0 && (
            <div className="done-plan-row" data-fk="项目">
              {要选项目 ? 星("项目") : <span className="done-plan-k">项目</span>}
              {要选项目 ? (
                <div className="done-plan-v">
                  <Select aria-label="关联项目" disabled={!!问.忙} className="done-plan-pick" placeholder="选择关联项目" status={格错("项目") ? "error" : undefined} value={项目 ?? undefined} onChange={(v: string) => set项目(v)} options={项目选项} />
                  {错行("项目")}
                  {可一键 && <div className="fu-np"><QuickNurture customerId={plan.customerId} on建好={建好了} /></div>}
                  {选的售后 && <div className="done-plan-as"><AfterSaleLockTag /></div>}
                </div>
              ) : (
                <span className="done-plan-proj">{项目们![0].name}</span>
              )}
            </div>
          )}
          <div className="done-plan-row">
            <span className="done-plan-k">方式</span>
            <div className="done-plan-v"><FollowMethodSelect
              没存上={{ 话: 没存上, customerId: plan.customerId, projectId: 挂的项目 }}
              aria-label="跟进方式"
              style={{ width: 180 }}
              type={类型}
              method={方式}
              类型们={跟进类型们(外贸).filter((t) => t.value !== "TASK" && t.value !== "REMIND")}
              onChange={(v) => { 人改了方式(); set类型(v.type); set方式(v.method); }}
            /></div>
          </div>
          <div className="done-plan-row" data-fk="一句话">
            {星("一句话")}
            <div className="done-plan-v">
            <Input.TextArea
              aria-label="这次聊了什么"
              autoSize={{ minRows: 2, maxRows: 5 }}
              maxLength={2000}
              value={字} disabled={!!问.忙}
              onChange={(e) => { set字(e.target.value); 守.改了(); }}
              onPressEnter={(e) => { if (真回车(e) && (e.metaKey || e.ctrlKey)) 保存键.current?.querySelector("button")?.click(); }}
              placeholder="聊了什么、结果怎样，比如：客户要了新报价，下周回"
              status={格错("一句话") ? "error" : undefined}
            />
            {错行("一句话")}
            {!格错("一句话") && <FollowMeaningLine 内容={字} 类型={类型} 判定={判定} 说结果 复制={复制} />}
            {问.缺 && 字.trim() && <FollowContactAsk 问={问} customerId={plan.customerId} content={字} disabled={忙 || 已存} 附={下次日 ? { 下一步: 下次的主题(字.trim()), 下一步时间: 下次日 } : undefined} 记法={下次日 ? "记为项目进程：下次计划照排，也写进这条进程的正文；项目的下一步时间不改" : undefined} onPick={(id) => 保存(id).then((r) => { if (r.ok) 交出去(); return r; })} onNoted={记了进程} />}
            </div>
          </div>
          <div className="done-plan-row" data-fk="下次">
            <span className="done-plan-k">下次</span>
            <div className="done-plan-v">
            <Space wrap size={8}>
              <Segmented<下次>
                aria-label="下次跟进"
                value={下次}
                onChange={set下次}
                options={[{ value: "none", label: "不排" }, { value: "3", label: "3 天后" }, { value: "7", label: "7 天后" }, { value: "pick", label: "选日子" }]}
              />
              {下次 === "pick" && (
                <DatePicker
                  aria-label="下次跟进日期"
                  value={日子}
                  onChange={(d) => set日子(d)}
                  disabledDate={(d) => d.isBefore(dayjs().startOf("day"))}
                  allowClear={false}
                  status={格错("下次") ? "error" : undefined}
                />
              )}
            </Space>
            {错行("下次")}
            </div>
          </div>
          {短话 && <div role="status" className="rec-plan-said">{短话}</div>}
          {下次日 && <div className="done-plan-tip">{`会排一条 ${dayjs(下次日).format("M 月 D 日")}的计划：${下次的主题(字)}`}</div>}
          </>}
        </div>
      )}
    </Modal>
  );
}
