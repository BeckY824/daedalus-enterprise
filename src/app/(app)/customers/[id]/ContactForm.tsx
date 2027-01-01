"use client";

import { requiredText, isFormValidationError, 跳到第一处, 没填好话, 是没填好话 } from "@/lib/form-validation";
import CustomerSearchSelect from "@/components/CustomerSearchSelect";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import { Modal, Form, Input, Switch, Row, Col, AutoComplete, Button, Select, Space, Alert, App } from "antd";
import SaveButton from "@/components/SaveButton";
import SideDrawer from "@/components/kit/SideDrawer";
import { MinusCircleOutlined, PlusOutlined } from "@/components/icons";
import DatePicker from "@/components/BusinessDatePicker";
import { dayjs } from "@/lib/utils";
import { 性别们, 爱好上限, 联系人地址上限, 号码上限, 每人最多号码, 联系人姓名问题, 姓名号码至少一项, 撞号怎么办, 回收站话, 联系人显名 } from "@/lib/biz-core/customer-v2";
import { saveContact, saveUnassignedContact, 联系人号码先查 } from "@/actions/customer-detail-actions";
import { 同名没号码的 } from "./contact-nonumber";
import { 不算提交 } from "@/lib/stale-submit";
import { 挂到客户 } from "./contact-link-actions";
import RescueKey from "@/components/customer/RescueKey";
import type { 撞到的联系人 } from "@/lib/enterprise/contact-dedupe";
import type { ContactRow } from "./types";
import { useBusiness } from "@/lib/business-client";
import { 关系候选 } from "@/lib/business-config";
import { 聚焦首项 } from "@/lib/modal-focus";
import { useFormGuard } from "@/components/form-guard";
import InlineConfirm from "@/components/InlineConfirm"; import { WhyOff } from "@/components/SchemeC";
import { 跑出原因, type 做的结果 } from "@/lib/confirm-result";
import { 动作出错话 } from "@/lib/stale-deploy";
import { 清微信, 清过遮字 } from "@/lib/biz-core/contact-format";
import { useFormReject, type 字段对照 } from "@/components/form-reject";

/** 服务端拒绝对到哪一格：只认开头几个字；号码几行另由 号码哪一行 认；对不上的（撞号、没权限、别人改过）写在按钮上方 */
const 联系人字段对照: 字段对照 = [
  [/^请填写(联系人)?姓名/, ["name"]],
  [/^(电话|手机|号码已打码)/, ["phone"]],
  [/^性别/, ["gender"]],
  [/^生日/, ["birthday"]],
  [/^爱好/, ["hobby"]],
  [/^地址/, ["address"]],
  [/^关键联系人选项/, ["isPrimary"]],
  [/^那位客户已经不在了/, ["customerId"]],
];

/*
  与客户的关系。取值有限却不封闭（教培里有姑姑、哥哥，公司里有「副总」），
  所以用 AutoComplete 给常用项、同时允许自己填，不用 Select 硬约束。
  候选跟着业务配置走（lib/business-config.ts 的 关系候选，审查 M14）。

  数据库列名仍是 position（原本是 To B 的「职务」），
  改列要动迁移，而迁移纪律是只增不改；列名是内部的，界面上叫什么才是用户看到的。
*/

/**
 * 联系人表单。两处共用：学员记录页（已经知道是谁，不问）和联系人列表页
 * （跨学员的入口，必须先选人）。
 *
 * 不给列表页另写一份：两份表单迟早会长出不同的字段和不同的校验，
 * 而「这个人是谁的联系人」恰恰是唯一的差别——一个 Select 的事。
 */
export default function ContactForm({
  open,
  onClose,
  onSaved,
  customerId,
  学员们,
  record,
  未归属 = false,
  onDelete, 只看挡话,
  号码种类,
  职务选项,
  存法,
  能挂到本客户 = true,
  同名们,
  改那位,
}: {
  open: boolean;
  onClose: () => void;
  /** 新加到这位客户上的（新建、或撞号后挂过来）带上联系人 id，记录页拿它排最前、闪一下（11-03 C1-8）；改资料不带 */
  onSaved: (新加的?: string) => void;
  /** 记录页上给定；列表页上不给，改由表单里选 */
  customerId?: string;
  /** 只有不给 customerId 时才用得上：可选的学员 */
  学员们?: { id: string; name: string; label?: string }[];
  record: ContactRow | null;
  /**
   * 改的是一位从客户上移出的联系人（联系人页里写「未归属」那种）。
   * 这时「所属」可以不挑——不挑就还留在未归属，挑了就是挂回去
   */
  未归属?: boolean;
  /** 给了就在左下角摆「彻底删除」，点了就地确认一次（ls.ct.orphan）。联系人页上未归属的人只有这儿能删 */
  onDelete?: () => 做的结果 | Promise<做的结果>; /** 给了 = 只能看：格子、保存、彻底删除都灰着，表单顶上和按钮上都写这句（T-0957） */ 只看挡话?: string;
  /**
   * 企业版联系人改版（2026-10-29，定稿 P5 第 24 条）：给了就换成企业版那一套——性别、生日、爱好、地址，
   * 联系方式是几行「类型 + 号码」（类型来自字典 contactKind；active=false 的停用了，下拉里只给这位原来就用着的）。
   * 不给 = 手机 / 邮箱 / 微信三格（个人版、团队版、联系人列表页）
   */
  号码种类?: { 名: string; kind: string; active: boolean }[];
  /**
   * 企业版「职务」下拉的候选（10-31，字典 contactTitle）：企业版这一格叫「职务」，从下拉挑、也能手填字典外的叫法；
   * 存的还是 position 那一列，库里已有的文字原样显示。非企业版不看它，照旧「与客户关系」
   */
  职务选项?: string[];
  /**
   * 换一个存法（默认 saveContact）：受限客户详情（只负责项目的人）走 project-only-contact-actions.ts。
   * 给了就不摆「关键联系人」开关、撞号时不摆「挂到本客户」（那边都不收）
   */
  存法?: (x: Parameters<typeof saveContact>[0]) => Promise<{ ok: true; id: string } | { ok: false; error: string; 撞了?: 撞到的联系人[]; 回收站?: { 类型: string; 值: string } }>;
  /**
   * 客户页上新建时摆不摆「挂到本客户」（D-52）：页面用 客户事项挡 算好传进来。
   * 不给 = 摆。给了 存法（受限详情）本来就不摆
   */
  能挂到本客户?: boolean;
  /** 这位客户名下我能改的联系人：新建时同名又没号码的，先问是不是同一位（T-1207） */
  同名们?: ContactRow[];
  /** 答「是同一位」：不新建，弹框换成改那一位（刚填的号码带过去） */
  改那位?: (c: ContactRow) => void;
}) {
  const [form] = Form.useForm();
  const { message, modal } = App.useApp();
  const b = useBusiness();
  const 挑的 = Form.useWatch("customerId", form) as string | undefined;
  /** 未归属又还没挑客户：谈不上是谁的关键联系人，那个开关不摆 */
  const 还没归属 = 未归属 && !挑的;
  const 拒 = useFormReject(form, 联系人字段对照);
  /*
    保存中：网慢时连点两下会建出两条一样的记录（跟进带的 AI 待办和计划也各建两份，2026-10-02 排查）。
    校验没过（validateFields 抛出）也会走 finally 放开。
    也交给 useFormGuard 的「忙」：保存中不让关，不然没存上的原因没处看（T-0916）
  */
  const [存着, set存着] = useState(false);
  // 点外面不关、关前问一句、新建的草稿留在本机（2026-10-19 客户反馈，components/form-guard.tsx）。联系人页上挑客户的，客户不进草稿
  const 守 = useFormGuard({
    open,
    form,
    草稿键: record ? `编辑联系人:${record.id}` : `新建联系人:${customerId ?? "挑人"}`,
    编辑: !!record,
    关: () => { 拒.清(); onClose(); },
    忙: 存着,
    afterOpenChange: 聚焦首项,
    不存: customerId ? [] : ["customerId"],
  });

  const 企业 = !!号码种类;
  /** 答「是同一位」时刚填的几格：换到那一位后接着摆，算改过（T-1207） */
  const 带过去 = useRef<Record<string, unknown> | null>(null);
  /** 第一种还在用的（一般是手机）：新加一行默认它 */
  const 默认种类 = 号码种类?.find((x) => x.active)?.kind;
  useEffect(() => {
    if (!open) return;
    if (record) {
      if (带过去.current) form.resetFields(); // 弹窗没关、换的人：上一张刚填的字别当成那一位的原值
      form.setFieldsValue({
        ...record,
        customerId: undefined,
        ...(企业 ? { birthday: record.birthday ? dayjs(record.birthday) : null, 号码们: record.号码们?.length ? record.号码们 : [{ kind: 默认种类, value: "" }] } : {}),
      });
      if (带过去.current) {
        守.重记起始();
        form.setFieldsValue(带过去.current);
        守.改了();
        带过去.current = null;
      }
    } else {
      form.resetFields();
      form.setFieldsValue({ isPrimary: false, ...(企业 ? { 号码们: [{ kind: 默认种类, value: "" }] } : {}) });
    }
  }, [open, record, form, 企业, 默认种类]);
  /** 下拉里能选的类型：启用中的，加上这位原来就有、后来停用或改名的（原样摆着，不然一编辑就丢了） */
  const 类型选项 = (() => {
    if (!号码种类) return [];
    const 原有 = new Set((record?.号码们 ?? []).map((x) => x.kind));
    const 叫法 = (kind: string) => 号码种类.find((x) => x.kind === kind)?.名 ?? (kind.startsWith("custom:") ? kind.slice(7) : kind);
    const 们 = 号码种类.filter((x) => x.active || 原有.has(x.kind)).map((x) => ({ value: x.kind, label: x.active ? x.名 : `${x.名}（已停用）` }));
    for (const k of 原有) if (!们.some((x) => x.value === k)) 们.push({ value: k, label: 叫法(k) });
    return 们;
  })();
  const 叫法 = (kind: string) => 号码种类?.find((x) => x.kind === kind)?.名 ?? (kind.startsWith("custom:") ? kind.slice(7) : kind);
  /**
   * 号码几行（企业版）里被拦的是哪一行：服务端的话里带着「号码」或「类型名」，拿这几行现填的去对。
   * 对不出（如「最多记几个号码」）回 null，写在按钮上方
   */
  function 号码哪一行(因: string): (string | number)[] | null {
    if (!企业) return null;
    const 行们 = ((form.getFieldValue("号码们") ?? []) as { kind?: string; value?: string }[]).map((x) => ({ 类: x?.kind ? 叫法(x.kind) : "", 值: x?.value?.trim() ?? "" }));
    const 找 = (格: "kind" | "value", 是: (x: { 类: string; 值: string }) => boolean) => {
      const i = 行们.findIndex((x) => !!x.值 && 是(x));
      return i < 0 ? null : ["号码们", i, 格];
    };
    if (因.startsWith("号码类型「")) return 找("kind", (x) => !!x.类 && 因.startsWith(`号码类型「${x.类}」`));
    if (因.startsWith("号码已打码")) return 找("value", (x) => x.值.includes("*"));
    const 这类 = (x: { 类: string }) => !!x.类 && (因.startsWith(`${x.类}「`) || 因.startsWith(`${x.类}最多`));
    return 找("value", (x) => 这类(x) && 因.includes(`「${x.值}」`)) ?? 找("value", 这类);
  }
  /** 去掉一行之前先收掉几行的红字：后面的行会挪上来，红字跟着挪就对错行了 */
  function 收号码红字() {
    const 几行 = ((form.getFieldValue("号码们") ?? []) as unknown[]).length;
    form.setFields(Array.from({ length: 几行 }, (_, i) => ["kind", "value"].map((格) => ({ name: ["号码们", i, 格], errors: [] }))).flat());
  }
  /** 撞号黄条里摆不摆「挂到本客户」，话术和按钮用同一个条件 */
  const 能挂过来 = !record && !!customerId && !存法 && 能挂到本客户;
  /** 撞到的那位直接挂到本客户上（不新建），关框 */
  async function 挂过来(contactId: string) {
    if (!customerId || 存着) return;
    set存着(true);
    try {
      set就地错(null);
      const r = await 挂到客户(contactId, customerId).catch((出错) => ({ ok: false as const, error: 动作出错话(出错, "没关联上，请重试") }));
      if (!r.ok) return void set就地错(r.error);
      守.存好了();
      onSaved(contactId);
    } finally {
      set存着(false);
    }
  }

  /** 企业版姓名、联系方式一项都没填就点保存（设计语言 D3 · M4-d，D03）：两格一起标红，原因写在联系方式下面 */
  const [两格红, set两格红] = useState(false);
  /** 彻底删除没删成的原因：就地写在删除键旁（不弹顶部提示） */
  const [删错, set删错] = useState<string | null>(null);
  /**
   * 企业版号码查重撞了（P13 第 2 条）：不静默合并，框顶上摆撞到的那几位（看得到的能点进去）。
   * 号码全公司唯一（11-20，原来的「仍然保存」取消）：人核对后改号码，或在客户页上直接把那位挂到这位客户上
   */
  const [撞号, set撞号] = useState<撞到的联系人[] | null>(null);
  /** 号码在回收站里的客户上（审核 11-18 新建入口 P2-6，P-删-08）：拦下，框顶上摆「从回收站捞回」（同建档入口） */
  const [回收站号, set回收站号] = useState<{ 类型: string; 值: string } | null>(null);
  /** 撞号 / 回收站是失焦先查出来的（还没点保存）：黄条标题换一句；点保存撞了的照旧 */
  const [先查的, set先查的] = useState(false);
  /** 没改过的老微信号，去掉空格后撞了别处：存的时候照原样留着，那一格下面提示（T-1042） */
  const [老号撞, set老号撞] = useState<string[]>([]);
  useEffect(() => {
    const 老 = open && 企业 && record ? (record.号码们 ?? []).filter((x) => x.kind === "wechat" && 清微信(x.value).值 !== x.value.trim()) : [];
    if (!老.length) return;
    let 在 = true;
    联系人号码先查(老.map((x) => ({ kind: x.kind, value: x.value })), record!.id, customerId ?? null).then((r) => { if (在 && r.ok) set老号撞(r.老号撞 ?? []); }).catch(() => {});
    return () => { 在 = false; };
  }, [open, 企业, record, customerId]);
  const 查序 = useRef(0);
  /** dt.contact：号码那格失焦就查一遍撞没撞（企业版），撞了把黄条摆出来，给「挂到本客户」 */
  async function 失焦查号() {
    if (!企业) return;
    const 们 = ((form.getFieldValue("号码们") ?? []) as { kind?: string; value?: string }[])
      .filter((x) => x?.kind && x.value?.trim())
      .map((x) => ({ kind: x.kind!, value: x.value!.trim() }));
    const 序 = ++查序.current;
    if (!们.length) return;
    /*
      归属同保存（onOk 的 归属）：记录页给的 customerId；联系人页上挑的客户在表单里（3703 实操 #384：原来只传 customerId，
      联系人页挑了客户再填它本身的电话，失焦报撞号、保存却照存；填它自己联系人的号只给通用话术）
    */
    const 归属 = customerId ?? (form.getFieldValue("customerId") as string | undefined) ?? null;
    const r = await 不算提交(联系人号码先查, 们, record?.id ?? null, 归属).catch(() => null);
    if (序 !== 查序.current || !r?.ok) return;
    set老号撞(r.老号撞 ?? []);
    // 两条黄条只摆一条（复审 #384）：撞了收起回收站那条，回收站有收起撞号那条
    if (r.撞了.length) { set回收站号(null); set撞号(r.撞了); set先查的(true); }
    // 回收站里有（11-20 3703 实操）：失焦就摆「从回收站捞回」，同建档向导，不等点保存
    else if (r.回收站) { set撞号(null); set回收站号(r.回收站); set先查的(true); }
  }
  // 重新打开框时收起上次的黄条（渲染时比对，不放进 effect 里 setState）
  const [上次开着, set上次开着] = useState(open);
  if (上次开着 !== open) {
    set上次开着(open);
    if (open) { set撞号(null); set回收站号(null); set老号撞([]); }
  }
  /** 黄条里「挂到本客户」没成的原因：就地写在框顶上（不弹顶部提示，原型 g.notice） */
  const [就地错, set就地错] = useState<string | null>(null);
  /** 存上了、等对勾放完再交回去（SaveButton 的 成了）；这时点取消 / Esc 也照样交回去 */
  const 存好交回 = useRef<(() => void) | null>(null);
  function 交回() {
    const f = 存好交回.current;
    存好交回.current = null;
    f?.();
  }
  function 关或收尾() {
    if (存好交回.current) 交回();
    else 守.要关();
  }
  /** 保存键（原型 g.save）：保存中 / 已保存 / 没存上都在键里；回 { ok:false, error } = 没存上，原因写在那一格下面或按钮上方（lib/form-reject） */
  async function 保存(): Promise<{ ok: boolean; error?: string }> {
    if (存着) return { ok: false, error: "正在保存，请稍等" };
    set存着(true);
    set就地错(null);
    拒.清();
    try {
      const r = await onOk();
      if (!r.ok && !是没填好话(r.error ?? "")) 拒.落(r.error, 号码哪一行(r.error ?? ""));
      return r;
    } catch (error) {
      if (isFormValidationError(error)) return { ok: false, error: 没填好话 };
      const 因 = "保存失败，请刷新确认结果后重试";
      拒.落(因);
      return { ok: false, error: 因 };
    } finally {
      set存着(false);
    }
  }
  async function onOk(): Promise<{ ok: boolean; error?: string }> {
    if (企业) {
      const 号们 = ((form.getFieldValue("号码们") ?? []) as { value?: string }[]).map((x) => x?.value);
      if (联系人姓名问题(true, form.getFieldValue("name"), 号们)) {
        set两格红(true);
        // 姓名格没挂规则（企业版选填），validateFields 不抛 errorFields，跳到第一处 跳不到；这里自己把焦点放到姓名格
        await form.validateFields().catch(跳到第一处(form));
        window.setTimeout(() => form.focusField(["name"]), 0);
        return { ok: false, error: 没填好话 };
      }
    }
    const v = await form.validateFields().catch(跳到第一处(form));
    if (!v) return { ok: false, error: 没填好话 };
    // 记录页给的 customerId 说了算；列表页上它在表单里
    const 归属 = customerId ?? (v.customerId as string);
    if (未归属 && record) {
      // 未归属的人：挑了客户就是挂过去，不挑就还留在未归属、只改资料
      const r = await saveUnassignedContact({ id: record.id, 版本: record.updatedAt, ...v, isPrimary: Boolean(v.isPrimary), customerId: 归属 || null });
      if (!r.ok) return { ok: false, error: r.error };
      守.存好了();
      if ("没带回" in r && r.没带回) message.info(`有 ${r.没带回} 个项目已不在这位${b.customer}名下，角色没带回`, 8);
      存好交回.current = () => onSaved();
      return { ok: true };
    }
    // 企业版：新几格和号码几行另装一包（actions.ts 的 企业联系人资料），老三格由号码几行算，不再单交
    const { gender, birthday, hobby, address, 号码们, ...其余 } = v as Record<string, unknown> & { birthday?: { format: (f: string) => string } | null; 号码们?: { kind?: string; value?: string }[] };
    const 企业资料 = 企业
      ? {
          gender: (gender as string | undefined) ?? null,
          birthday: birthday ? birthday.format("YYYY-MM-DD") : null,
          hobby: (hobby as string | undefined) ?? null,
          address: (address as string | undefined) ?? null,
          号码们: (号码们 ?? []).filter((x) => x && x.value && x.value.trim()).map((x) => ({ kind: x.kind ?? "", value: x.value ?? "" })),
        }
      : null;
    const 那位 = !record && 改那位 ? 同名没号码的(同名们, v.name) : undefined;
    if (那位 && await modal.confirm({
      title: `已有一位「${那位.name}」还没号码，是同一位吗？`,
      okText: "是同一位", cancelText: "不是，另建一位", keyboard: false, maskClosable: false,
    })) {
      守.存好了();
      const { name: _名, customerId: _客, 号码们: _号, ...格们 } = v as Record<string, unknown>;
      带过去.current = { ...Object.fromEntries(Object.entries(格们).filter(([, x]) => x != null && x !== "" && x !== false)), ...(企业资料?.号码们.length ? { 号码们: 企业资料.号码们 } : {}) };
      改那位!(那位);
      return { ok: false, error: 没填好话 };
    }
    const r = await (存法 ?? saveContact)({ id: record?.id, 版本: record?.updatedAt, ...(企业 ? { ...其余, name: typeof 其余.name === "string" ? 其余.name : "" } : v), isPrimary: Boolean(v.isPrimary), customerId: 归属, ...(企业资料 ? { 企业: 企业资料 } : {}) } as Parameters<typeof saveContact>[0]);
    // 原来不看返回值：联系人刚被别人移出、或电话不收时，弹框卡在那儿什么也不说（排查 D8）
    if (!r.ok) {
      if ("撞了" in r && r.撞了?.length) { set先查的(false); set回收站号(null); set撞号(r.撞了); return { ok: false, error: "号码撞了，看框顶上" }; }
      if ("回收站" in r && r.回收站) { set先查的(false); set撞号(null); set回收站号(r.回收站); return { ok: false, error: "号码在回收站里，看框顶上" }; }
      return { ok: false, error: r.error };
    }
    守.存好了();
    存好交回.current = () => onSaved(record ? undefined : r.id);
    return { ok: true };
  }

  const 脚 = (() => {
    const 原来的 = (
      <>
        <Button onClick={关或收尾}>取消</Button>
        <WhyOff why={只看挡话} placement="topRight"><SaveButton disabled={只看挡话 ? true : undefined} 做={() => 保存()} 已保存={record ? "已保存" : "已添加"} 没保存="没存上" 原因在别处={(因) => 拒.原因在别处(因) || 是没填好话(因)} 成了={交回}>保存</SaveButton></WhyOff>
      </>
    );
    const 键们 = onDelete ? (
      <div style={{ flex: "1 1 100%", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span className="ls-ct-del">
          {只看挡话 ? <WhyOff why={只看挡话} placement="topLeft"><Button danger type="text" disabled>彻底删除</Button></WhyOff> : <InlineConfirm
            问="彻底删掉这位联系人？删了不能找回"
            是="彻底删除"
            做={async () => {
              const 因 = await 跑出原因(onDelete);
              set删错(因);
              return 因 ? { ok: false, error: 因 } : { ok: true };
            }}
          >
            <Button danger type="text">
              彻底删除
            </Button>
          </InlineConfirm>}
          {删错 && <span className="ls-row-err" role="alert" title={删错}>{删错}</span>}
        </span>
        <div style={{ display: "flex", gap: 8 }}>{原来的}</div>
      </div>
    ) : (
      原来的
    );
    return <>{拒.总错行}{键们}</>;
  })();
  const 身 = (
    <>
      {就地错 && <div className="csq-err" role="alert">{就地错}</div>}
      {回收站号 && (
        <Alert
          type="warning"
          showIcon
          className="cf-trash-hit"
          data-testid="contact-trash-hit"
          // 号码全公司唯一：捞回后号码记在捞回的那位客户身上，这位联系人照样存不下，所以不说「捞回就能存」（复审 #384）
          message={回收站话(先查的)}
          description={回收站号.值 === 清过遮字 ? "要捞回请找系统管理员" : <RescueKey 类型={回收站号.类型} 值={回收站号.值} 捞回了={() => {}} />}
        />
      )}
      {撞号 && (
        <Alert
          type="warning"
          showIcon
          style={{ marginTop: 8 }}
          message={先查的 ? "这个号码已经记在别的联系人或客户身上，先核对一下" : "这些号码已经记在别的联系人或客户身上，本次没保存"}
          description={
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              {撞号.map((x, i) => (
                <div key={`${x.kind}-${x.value}-${i}`} style={{ overflowWrap: "anywhere" }}>
                  {叫法(x.kind)} {x.value}：
                  {x.别线公海 ? (
                    `${b.customer}「${x.customerName}」在${x.别线公海}公海`
                  ) : x.客户本身 ? (
                    x.customerId ? (
                      <Link href={`/customers/${encodeURIComponent(x.customerId)}`} target="_blank">{b.customer}「{x.customerName}」本身的号码<LinkPending /></Link>
                    ) : `${x.同事}名下的一位${b.customer}（不在你的范围，可与他核实）`
                  ) : x.contactId && x.customerId ? (
                    <>
                      <Link href={`/customers/${encodeURIComponent(x.customerId)}`} target="_blank">
                        {联系人显名(x.name)}（{x.customerName}）
                        <LinkPending />
                      </Link>
                      {/* 客户页上新建：多半就是同一个人，直接挂过来比再建一位好 */}
                      {能挂过来 && x.customerId !== customerId && (
                        <Button type="link" size="small" style={{ padding: "0 4px", height: "auto" }} disabled={存着} onClick={() => void 挂过来(x.contactId!)}>
                          关联到本{b.customer}
                        </Button>
                      )}
                    </>
                  ) : (
                    `${x.同事}名下的一位联系人（不在你的范围，可与他核实）`
                  )}
                </div>
              ))}
              {/* 按真给得出的动作说（11-20 3703 实操）：摆了「挂到本客户」键才提它，撞本客户自己的联系人叫改号码 */}
              <div data-testid="contact-dup-advice">{撞号怎么办(撞号, customerId ?? 挑的, 能挂过来, b.customer)}</div>
            </div>
          }
        />
      )}
      {守.提示}
      <Form form={form} disabled={只看挡话 ? true : undefined} layout="vertical" style={{ marginTop: 8 }} onValuesChange={(改) => { 拒.清(改); 守.改了(); 查序.current++; if (撞号) set撞号(null); if (回收站号) set回收站号(null); if (两格红) set两格红(false); }}>
        {/* 设计语言 D3 · M4-d（D03）：规矩先写在上面，不等点了保存才知道 */}
        {只看挡话 ? <div className="cf-rule" data-testid="contact-view-only">{只看挡话}</div> : 企业 && <div className="cf-rule">姓名、联系方式至少填一项</div>}
        <Row gutter={16}>
          {/* 从联系人列表进来时先选人：联系人挂在某一位学员下面，没有归属的联系人没有意义 */}
          {!customerId && (
            <Col span={24}>
              <Form.Item
                name="customerId"
                label={`所属${b.customer}`}
                rules={未归属 ? [] : [{ required: true, message: `请选择所属${b.customer}` }]}
                extra={未归属 && !挑的 ? `现在不在任何${b.customer}下面。挑一位就挂过去，不挑就还留在未归属` : undefined}
              >
                <CustomerSearchSelect
                  allowClear={未归属}
                  onChange={(id) => {
                    if (未归属) form.setFieldValue("isPrimary", id === record?.fromCustomerId && record?.wasPrimary === true && record?.现关键 == null);
                  }}
                  placeholder={未归属 ? `未归属（挑一位${b.customer}挂过去）` : `搜索并选择一位${b.customer}`}
                  // 重名的显示成「王强（星辰科技 · 尾号 1111）」，不然两行一样的「王强」挑错了也看不出（2026-10-04 J-016）
                  initialOptions={学员们}
                />
              </Form.Item>
            </Col>
          )}
          <Col span={12}>
            {/* 企业版姓名选填（11-17 员工反馈）：姓名和联系方式至少一项，空着存空串、显示「—」；别的版本照旧必填 */}
            <Form.Item
              name="name"
              label="姓名"
              rules={企业 ? [] : [requiredText("请填写姓名")]}
              {...(企业 && 两格红 ? { validateStatus: "error" as const } : {})}
            >
              <Input placeholder="张伟" />
            </Form.Item>
          </Col>
          <Col span={12}>
            {企业 ? (
              <Form.Item name="position" label="职务">
                <AutoComplete aria-label="职务" options={(职务选项 ?? []).map((v) => ({ value: v }))} placeholder="下拉挑，或直接填" allowClear />
              </Form.Item>
            ) : (
              <Form.Item name="position" label={`与${b.customer}关系`}>
                <AutoComplete options={关系候选(b).map((v) => ({ value: v }))} placeholder={关系候选(b)[0]} />
              </Form.Item>
            )}
          </Col>
          {企业 ? (
            <>
              <Col span={12}>
                <Form.Item name="gender" label="性别">
                  <Select allowClear placeholder="不填" options={性别们.map((g) => ({ value: g, label: g }))} />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item name="birthday" label="生日">
                  <DatePicker style={{ width: "100%" }} placeholder="选日子" disabledDate={(d) => d.isAfter(dayjs(), "day")} />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item name="hobby" label="爱好">
                  <Input maxLength={爱好上限} placeholder="如 高尔夫、茶" />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item name="address" label="地址">
                  <Input maxLength={联系人地址上限} placeholder="可收件的真实地址" />
                </Form.Item>
              </Col>
              {/* 联系方式几行（类型 + 号码）：一人可以有好几个手机、座机、微信……类型在「设置 → 字典 → 号码类型」里加 */}
              <Col span={24}>
                <div style={{ marginBottom: 8 }}>联系方式</div>
                <Form.List name="号码们">
                  {(行们, { add, remove }) => (
                    <>
                      {行们.map((行) => (
                        // 外面这层 Form.Item 只为接住里面两格（noStyle）的红字，写在这一行下面
                        <Form.Item key={行.key} style={{ marginBottom: 8 }}>
                        <Space.Compact block>
                          <Form.Item name={[行.name, "kind"]} noStyle rules={[{ required: true, message: "选类型" }]}>
                            <Select style={{ width: 130 }} options={类型选项} aria-label="号码类型" onChange={() => form.setFields([{ name: ["号码们", 行.name, "value"], errors: [] }])} />
                          </Form.Item>
                          <Form.Item name={[行.name, "value"]} noStyle>
                            <Input maxLength={号码上限} placeholder="号码或账号" aria-label="号码" status={两格红 ? "error" : undefined} onBlur={() => void 失焦查号()} />
                          </Form.Item>
                          <Button icon={<MinusCircleOutlined />} onClick={() => { 收号码红字(); remove(行.name); }} aria-label="去掉这一行" />
                        </Space.Compact>
                        {老号撞.length > 0 && (
                          <Form.Item noStyle shouldUpdate>
                            {() => 老号撞.includes(String(form.getFieldValue(["号码们", 行.name, "value"]) ?? "").trim()) && (
                              <div className="ant-form-item-extra" role="status">这个微信号去掉空格后和别处的号重复，先照原样留着，请核对</div>
                            )}
                          </Form.Item>
                        )}
                        </Form.Item>
                      ))}
                      {两格红 && <div className="ant-form-item-explain-error cf-two-err" role="alert">{姓名号码至少一项}</div>}
                      {行们.length < 每人最多号码 && (
                        <Button type="dashed" block icon={<PlusOutlined />} onClick={() => add({ kind: 默认种类, value: "" })} style={{ marginBottom: 16 }}>
                          加一个联系方式
                        </Button>
                      )}
                    </>
                  )}
                </Form.List>
              </Col>
            </>
          ) : (
            <>
              <Col xs={24} sm={12}>
                <Form.Item name="phone" label="手机号">
                  <Input placeholder="13800002211" />
                </Form.Item>
              </Col>
              <Col xs={24} sm={12}>
                <Form.Item name="email" label="邮箱">
                  <Input placeholder="name@company.com" />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item name="wechat" label="微信">
                  <Input placeholder="微信号" />
                </Form.Item>
              </Col>
            </>
          )}
          {!还没归属 && !存法 && (
            <Col span={12}>
              <Form.Item name="isPrimary" label="关键联系人" valuePropName="checked" extra={!未归属 || 挑的 !== record?.fromCustomerId ? undefined : record?.现关键 != null ? `现在的关键联系人是「${record.现关键 || "未填姓名"}」，打开开关会换成这位` : record?.wasPrimary == null ? "移出前是否关键未记录，请核对后选择" : undefined}>
                <Switch checkedChildren="是" unCheckedChildren="否" />
              </Form.Item>
            </Col>
          )}
          <Col span={24}>
            <Form.Item name="remark" label="备注">
              <Input.TextArea rows={2} placeholder="决策角色、沟通偏好、注意事项…" />
            </Form.Item>
          </Col>
        </Row>
      </Form>
    </>
  );
  // 设计语言 D3 · M4-b / M4-d（D14）：新建叫「新建联系人」；编辑时名字空着只写「编辑联系人」，不写「· —」
  const 题 = record ? (record.name?.trim() ? `编辑联系人 · ${record.name}` : "编辑联系人") : "新建联系人";

  const 框 = { open, title: 题, destroyOnHidden: true, footer: 脚, children: 身 };
  // 未归属联系人（联系人页）走右侧抽屉，和全站右侧面板一个样；其余居中弹窗
  return 未归属
    ? <SideDrawer {...框} 宽={480} 模块 mask={守.弹窗.mask} afterOpenChange={守.弹窗.afterOpenChange} onClose={关或收尾} />
    : <Modal {...框} {...守.弹窗} onCancel={关或收尾} width={560} />;
}
