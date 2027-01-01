"use client";

/**
 * 项目详情「发票」卡（金额第二刀 B2 单）：每张发票的金额、币种、开票日期、登记人、附件数、状态；合计按币种分行；
 * 手填数对不上时写「手填 X，请财务核对」；新增 / 改（金额变了原因必填）/ 作废（原因必填）；已作废灰显在最后并能看原因。
 * 只在凭证开着、且有权看合同金额的人面前由 load.ts 给数据（p.凭证卡），关着整块不存在。
 * 「能写」旗已含口径 ①（录不录金额）③（结算确认后财务能不能改），界面只认旗；服务端 proof-actions.ts 再判一遍。
 */
import ReasonWrite from "@/components/ReasonWrite";
import { 手填原因缺话, 规整手填原因, type 原因门槛 } from "@/lib/enterprise/reason-text";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { 开票卡数据 } from "@/packs/finance/lib/board/invoice-ask-db";
import DatePicker from "@/components/BusinessDatePicker";
import { Button, Card, Checkbox, Input, InputNumber, Select } from "antd";
import dayjs from "dayjs";
import AmountInput, { 金额认不出 } from "@/components/AmountInput";
import SaveButton from "@/components/SaveButton";
import { useConsequence } from "@/components/ConsequenceDialog";
import ReasonChips, { 原因成句, 原因缺话 } from "@/components/ReasonChips";
import { InfoTip } from "@/components/SchemeC";
import { useFormReject, type 字段对照 } from "@/lib/form-reject";
import { 币种选项, 金额 } from "@/lib/currency";
import { 发票号码提示, 发票号码软提示, 发票号码要填话, 整张票金额要填话, 同号要核对话, 作废过还录红字话, 重开后红字话, 金额刚被改过话, 整张刚被改过话, 整张票变了, 改额叫法, 规整发票号码, 自动对申请, type 已录项 } from "@/lib/project-core/proof-rules";
import { 发票排序, 发票金额字, 开票日字, 发票行按钮, 原因其他设定, 改金额字, 发票卡落点, type 发票卡条, type 发票卡数据 } from "@/lib/project/proof-card";
import { 发票作废原因选项, 发票改金额原因选项 } from "@/lib/project-core/proof-card";
import { useLinkFocus, 指着 } from "@/lib/link-focus";
import { useCardName } from "@/app/(app)/projects/[id]/card-names";
import { useInvoiceOcr, OcrBar, 格子 } from "@/packs/finance/ui/projects/id/InvoiceOcr";
import { 计数题 } from "@/app/(app)/projects/[id]/ProjectFold";
import { ProofFiles, 按扩展认 } from "@/packs/finance/ui/projects/id/ProofFiles";
import { 超限说明 } from "@/lib/attachment-rules";
import { 凭证不收说明 } from "@/lib/project/proof-card";
import { useInvoiceQueue, 取下一张发票, 清发票队 } from "@/packs/finance/ui/projects/id/invoice-handoff";
import { 建发票Action, 改发票Action, 作废发票Action, 列凭证Action } from "@/packs/finance/ui/projects/id/proof-actions";
import { 不算提交 } from "@/lib/stale-submit";
import { useHeldFiles } from "@/components/FormDraft";
import ApproveNote from "@/components/ApproveNote";
import { 登记附件 } from "@/lib/form-draft";

export { 发票卡落点 };

/** 号：发票号码（必填）；跨订单声明：含几单（≥2）+ 整张票金额，只在这个号码第一次录时填 */
type 草稿 = { 数: number | null; 币: string; 日: string | null; 号: string; 多单: boolean; 单数: number | null; 整张: number | null; /** 红字发票（财务板块开着时才勾得上） */ 红?: boolean; /** 对上哪张开票申请 */ askId?: string;
  /** 以下只在财务板块开着时有：抬头只用来对申请、不入库；种 / 率 = 票种、税点；自动 = askId 是系统对上的 */ 抬头?: string; 种?: string | null; 率?: number | null; 自动?: boolean; /** 处理这张申请时附给申请人的一句 */ 附言?: string };
type 可对申请 = Pick<开票卡数据["申请们"][number], "id" | "title" | "amount" | "currency" | "invoiceKind" | "taxRate">;
/** 选了申请：金额、币种照申请带上 */
const 带申请 = (d: 草稿, a: 可对申请 | undefined): 草稿 => (a ? { ...d, askId: a.id, 数: a.amount, 币: a.currency, 抬头: a.title, 种: a.invoiceKind, 率: a.taxRate, 自动: false } : { ...d, askId: undefined, 自动: false });
/** 抬头 / 金额 / 币种一动：没手选过就按唯一对得上的那张自动选上，对不上了撤回自动选的 */
function 自动对(前: 草稿, d: 草稿, 申请们: 可对申请[] | undefined): 草稿 {
  if (!申请们 || (d.askId && !d.自动) || (前.抬头 === d.抬头 && 前.数 === d.数 && 前.币 === d.币)) return d;
  const { id } = 自动对申请(申请们, { 抬头: d.抬头 ?? "", 数: d.数, 币: d.币 });
  if (id) return { ...带申请(d, 申请们.find((a) => a.id === id)), 抬头: d.抬头, 自动: true };
  return d.自动 ? { ...d, askId: undefined, 自动: false, 种: undefined, 率: undefined } : d;
}
const 草稿of = (i: 发票卡条, 板块?: boolean): 草稿 => ({ ...(板块 ? { 种: i.票种 ?? null, 率: i.税点 ?? null } : {}), 数: i.amount, 币: i.currency, 日: i.invoiceDate, 号: i.发票号码 ?? "", 多单: i.含订单数 != null, 单数: i.含订单数, 整张: i.整张票金额, 红: (i.amount ?? 0) < 0 });
const 新草稿 = (币: string): 草稿 => ({ 数: null, 币, 日: null, 号: "", 多单: false, 单数: null, 整张: null });
/** 标记：财务核对过「这个号码已经录在哪几个订单」之后带上的指纹（服务端随清单下发的：号码 + 已录发票 id 排序）；服务端保存时按现在的已录发票重算，对不上不存 */
const 提交of = (d: 草稿, 录金额: boolean, 标记?: string) => ({
  ...(d.askId && !d.红 ? { askId: d.askId, ...(d.附言 ? { 附言: d.附言 } : {}) } : {}),
  ...(d.种 !== undefined ? { invoiceKind: d.种 } : {}), ...(d.率 !== undefined ? { taxRate: d.率 } : {}),
  ...(录金额 ? { amount: d.数 } : {}), currency: d.币, invoiceDate: d.日, invoiceNo: d.号,
  ...(d.多单 ? { orderCount: d.单数, ...(录金额 ? { invoiceTotal: d.整张 } : {}) } : {}),
  ...(标记 != null ? { crossChecked: 标记 } : {}),
  ...(d.红 ? { red: true } : {}),
});
type 提交结果 = { ok: boolean; /** 问一句，照记再交就存 */ 要问?: boolean; error?: string; 提醒?: string; 需核对?: 已录项[]; 核对指纹?: string };
/** 核对针对的是哪一份填写：号码、金额、币种、单数、整张金额任一变了，核对作废、回到普通保存键 */
const 核对键of = (d: 草稿) => JSON.stringify([d.号.trim(), d.数, d.币, d.多单 ? d.单数 : null, d.多单 ? d.整张 : null]);
/** 发票表单不是 antd Form、没有可挂红字的格：被拒的原因一律写在保存键上方一行（form-reject 的「对不上任何格」那条路），不再浮在键上盖住勾选行（小账 9） */
const 无格对照: 字段对照 = [];
const 无格表 = { setFields: () => {}, scrollToField: () => {}, focusField: () => {}, getFieldInstance: () => null };
/** 保存键点不了时，还差什么（一句话摆在键旁边） */
const 还差of = (d: 草稿, 录金额: boolean): string[] => [
  ...(录金额 && d.红 && d.数 != null && d.数 > 0 ? ["红字发票的金额要填负数"] : []),
  ...(!d.号.trim() ? [发票号码要填话] : []),
  ...(录金额 && (d.数 == null || d.数 === 0 || 金额认不出(d.数)) ? ["发票金额要填"] : []),
  ...(录金额 && !d.日 ? ["开票日期要选"] : []),
  ...(d.多单 && d.单数 == null ? ["含几个订单要填"] : []),
  ...(d.多单 && 录金额 && d.整张 == null ? [整张票金额要填话] : []),
];
/** 改金额的原因（T-0751）：选项和长度上限走作废原因那一套 */
const 改额原因of = (叫: string) => ({ 选项: 发票改金额原因选项, 叫: `改${叫}的原因`, 其他: 原因其他设定 });
/** 打开「改」表单时看到的旧值：金额 / 币种 / 整张票金额变了就要选原因；号码用来判整张票金额是不是还是同一个号码的 */
type 原值 = { 数: number | null; 币: string; 号: string | null; 整: number | null };
const 已录行字 = (x: 已录项) => `「${x.订单名}」${x.在回收站 ? "（在回收站）" : ""}${x.在公海 ? "（在公海）" : ""} · 登记人 ${x.登记人}`;

function InvoiceForm({ 值, 改: 改值, 做, 取消, 录金额, 存字, 识别用, 默认币, 换文件, 带入, 原额, 能红, 申请们, 门槛, 草稿键, 项目 }: { 项目?: string; /** 原因填写开着（T-1041）：改金额的原因直接写 */ 门槛?: 原因门槛; 草稿键?: string; /** 新增时给财务：在途的开票申请 */ 申请们?: 可对申请[]; /** 财务板块开着：摆「红字发票」勾选 */ 能红?: boolean; 值: 草稿; 改: (d: 草稿) => void; /** 改已有发票才给 */ 原额?: 原值; 做: (标记?: string, 改额因?: string, 照记?: boolean) => Promise<提交结果>; 取消: () => void; 录金额: boolean; 存字: string; /** 新增时才有「上传发票自动填」；改已有发票不摆 */ 识别用?: boolean; 默认币?: string; 换文件?: (f: File | null) => void; /** 从「上传附件」带来的发票文件：打开表单就送去识别（只送一次） */ 带入?: File | null }) {
  const 拒 = useFormReject(无格表, 无格对照);
  const 识 = useInvoiceOcr({ 项目, 值, 改值, 默认币: 默认币 ?? 值.币, 录金额, 换文件, 整理: (前, 后) => 自动对(前, 后, 申请们) });
  const 已带入 = useRef(false);
  const 选带入 = 识.选;
  useEffect(() => { if (带入 && !已带入.current) { 已带入.current = true; void 选带入(带入, true); } }, [带入, 选带入]);
  const 改 = (到: 草稿) => { const d = 自动对(值, 到, 申请们); 拒.清(); 识.摸(值, d); 改值(d); };
  const 对得上 = 申请们 && !值.askId && !值.红 ? 自动对申请(申请们, { 抬头: 值.抬头 ?? "", 数: 值.数, 币: 值.币 }).几张 : 0;
  // 人手选的申请不替他动，对不上只在旁边说一句（自动选的对不上时已经撤回了）
  const 选的 = !值.红 && !值.自动 ? 申请们?.find((a) => a.id === 值.askId) : undefined;
  const 选的对不上 = !!选的 && !自动对申请([选的], { 抬头: 值.抬头 ?? "", 数: 值.数, 币: 值.币 }).几张;
  const [因选, set因选] = useState<string | null>(null);
  const [因写, set因写] = useState("");
  const 收草稿 = useRef<(() => void) | null>(null);
  const 本变 = 录金额 && !!原额 && (值.数 !== 原额.数 || 值.币 !== 原额.币);
  const 整变 = 录金额 && !!原额 && 整张票变了(规整发票号码(值.号) === (原额.号 ?? ""), 原额.整, 值.多单 ? 值.整张 : null);
  const 要原因 = 本变 || 整变;
  const 改额原因 = 改额原因of(改额叫法(本变, 整变, 值.多单 || 原额?.整 != null));
  const 还差 = [...还差of(值, 录金额), ...[要原因 && (门槛 ? 手填原因缺话(因写, 门槛, "改发票金额") : 原因缺话(改额原因, 因选, 因写))].filter((x): x is string => !!x)];
  const 缺 = 还差.length > 0;
  const 红 = !!能红 && 录金额 && !!值.红;
  // 这个号码在别的订单已经录过、没超整张总额：服务端先回已录订单清单，财务核对后点「已核对，继续保存」带标记再存
  const [核对状态, set核对] = useState<{ 清单: 已录项[]; 指纹: string; 键: string } | null>(null);
  // 填写一变核对就作废（算出来的，不靠副作用清）：回到普通保存键，再存一次会重新拿清单和指纹
  const 核对 = 核对状态 && 核对状态.键 === 核对键of(值) ? 核对状态 : null;
  const [红问状态, set红问] = useState<{ 话: string; 键: string } | null>(null);
  const 红问 = 红问状态 && 红问状态.键 === 核对键of(值) ? 红问状态 : null;
  const 存 = async (标记?: string, 照记?: boolean) => {
    const 键 = 核对键of(值);
    const r = await 做(标记, 要原因 ? (门槛 ? 规整手填原因(因写) : 原因成句(改额原因, 因选, 因写) ?? undefined) : undefined, 照记);
    if (r.ok) 收草稿.current?.();
    if (!r.ok && r.要问 && r.error) {
      拒.清();
      set红问({ 话: r.error, 键 });
    } else if (!r.ok && r.需核对?.length && r.核对指纹) {
      // 清单换成服务端此刻最新的；又被同一句「要核对」拦下不重复报错（旧的原因也收掉，红字只留这次的）
      拒.清();
      set核对({ 清单: r.需核对, 指纹: r.核对指纹, 键 });
    } else if (r.ok) { set核对(null); set红问(null); 拒.清(); }
    else if (r.error && !r.error.startsWith(同号要核对话)) 拒.落(r.error);
    return r;
  };
  return (
    <div className="pi-form" data-testid="invoice-form">
      {识别用 && <OcrBar 识别={识} />}
      {!!申请们?.length && !值.红 && <Input addonBefore="抬头" aria-label="发票抬头" placeholder="对开票申请用" maxLength={100} value={值.抬头 ?? ""} onChange={(e) => 改({ ...值, 抬头: e.target.value })} />}
      {对得上 > 1 && <div role="status" className="muted" data-testid="invoice-ask-many">有 {对得上} 张申请对得上，请选一张</div>}
      {!!申请们?.length && !值.红 && <Select aria-label="对应开票申请" allowClear placeholder="对应哪张开票申请（可不选）" className="fin-row" value={值.askId} options={申请们.map((a) => ({ value: a.id, label: `${a.title} · ${金额(a.amount, a.currency)}` }))} onChange={(v?: string) => 改(带申请(值, 申请们.find((a) => a.id === v)))} />}
      {选的对不上 && <div role="status" className="muted" data-testid="invoice-ask-mismatch">抬头、金额或币种和选的这张开票申请对不上，请核对</div>}
      <格子 格="号" 识别={识别用 ? 识 : null} 类="pi-fld-no"><Input className="pi-no-input" addonBefore="发票号码" aria-label="发票号码" placeholder="必填" maxLength={40} value={值.号} onChange={(e) => 改({ ...值, 号: e.target.value })} />{值.币 === "CNY" && /^\d{8}$/.test(值.号.trim()) ? <span className="pi-ocr-tag pi-no-hint" data-testid="invoice-no-soft">{发票号码软提示}</span> : <span className="pi-ocr-tag pi-no-hint" data-testid="invoice-no-hint">{发票号码提示}</span>}</格子>
      {录金额 && <格子 格="数" 识别={识别用 ? 识 : null}><AmountInput aria-label="发票金额" addonBefore="金额" 收负数={红} min={能红 ? undefined : 0.01} max={1e12} precision={2} placeholder="发票金额" currency={值.币} value={值.数} onChange={(v) => 改({ ...值, 数: v })} /></格子>}
      <格子 格="币" 识别={识别用 ? 识 : null}><Select aria-label="发票币种" showSearch optionFilterProp="label" value={值.币} options={币种选项()} onChange={(v: string) => 改({ ...值, 币: v })} /></格子>
      <格子 格="日" 识别={识别用 ? 识 : null}><DatePicker aria-label="开票日期" allowClear={!录金额} value={值.日 ? dayjs(值.日, "YYYY-MM-DD") : null} onChange={(v) => 改({ ...值, 日: v ? v.format("YYYY-MM-DD") : null })} /></格子>
      {能红 && <Select aria-label="票种" allowClear placeholder="专票 / 普票" value={值.种 ?? undefined} options={["普票", "专票"].map((x) => ({ value: x, label: x }))} onChange={(v?: string) => 改({ ...值, 种: v ?? null })} />}
      {能红 && <InputNumber aria-label="税点" addonBefore="税点" addonAfter="%" min={0} max={100} value={值.率 ?? null} onChange={(v) => 改({ ...值, 率: typeof v === "number" ? v : null })} />}
      {能红 && 录金额 && (
        <div className="pi-multi">
          <Checkbox aria-label="红字发票" checked={红} onChange={(e) => 改(e.target.checked ? { ...值, 红: true, 多单: false, 单数: null, 整张: null } : { ...值, 红: false })}>红字发票</Checkbox>
          <InfoTip text="冲减已开的发票用：金额填负数，号码用红字发票自己的号码。原票已经作废的，不用再录红字。" />
        </div>
      )}
      {!红 && <div className="pi-multi">
        <Checkbox aria-label="这张票含多个订单" checked={值.多单} onChange={(e) => { 拒.清(); 识.切多单(e.target.checked); }}>这张票含多个订单</Checkbox>
        {值.多单 && (
          <>
            <InputNumber aria-label="含几个订单" addonBefore="含几单" min={2} max={50} precision={0} placeholder="含几个订单" value={值.单数} onChange={(v) => 改({ ...值, 单数: typeof v === "number" ? v : null })} />
            {录金额 && <格子 格="整" 识别={识别用 ? 识 : null}><AmountInput aria-label="整张票金额" addonBefore="整张金额" min={0.01} max={1e12} precision={2} placeholder="整张票金额" currency={值.币} value={值.整张} onChange={(v) => 改({ ...值, 整张: v })} /></格子>}
            <span className="muted pi-multi-tip">只在这个号码第一次录时声明；其他订单再录同一个号码时，各订单合计不能超过整张票金额。</span>
          </>
        )}
      </div>}
      {要原因 && 门槛 && <div className="pi-reason"><ReasonWrite 收草稿={收草稿} 写={因写} on写={(s) => { 拒.清(); set因写(s); }} 填写={{ 叫: 改额原因.叫, 门槛, 来源: "改发票金额", 提示: `写清原来哪里不对，至少 ${门槛.字} 个字`, 草稿键: 草稿键 ?? null }} /></div>}
      {要原因 && !门槛 && <div className="pi-reason"><ReasonChips 原因={改额原因} 选={因选} 写={因写} on选={(o) => { 拒.清(); set因选(o); }} on写={(s) => { 拒.清(); set因写(s); }} /></div>}
      {核对 && (
        <div className="pi-cross" role="status" data-testid="invoice-cross-check">
          <b className="pi-cross-title">同一张票分录前核对</b>
          <span className="muted">{同号要核对话}</span>
          <ul className="pi-cross-list">{核对.清单.map((x) => <li key={x.订单名 + x.登记人} data-testid="invoice-cross-row">{已录行字(x)}</li>)}</ul>
          {拒.总错行}
          <SaveButton disabled={缺} 做={() => 存(核对.指纹)} 已保存="已保存" 原因在别处={(原因) => 原因 === 同号要核对话 || 原因.startsWith(同号要核对话) || 拒.原因在别处(原因)} data-testid="invoice-cross-confirm">已核对，继续保存</SaveButton>
        </div>
      )}
      {!核对 && 拒.总错行}
      {红问 && (
        <div className="pi-cross" role="status" data-testid="invoice-red-ask">
          <span>{红问.话}</span>
          <SaveButton disabled={缺} 做={() => 存(undefined, true)} 已保存="已保存" 原因在别处={拒.原因在别处} data-testid="invoice-red-confirm">照记</SaveButton>
        </div>
      )}
      <div className="pi-form-acts">
        <Button onClick={取消}>取消</Button>
        {!!申请们 && !!值.askId && !红 && <ApproveNote 值={值.附言 ?? ""} 改={(v) => 改({ ...值, 附言: v })} />}
        {!核对 && !红问 && <SaveButton disabled={缺} 做={() => 存()} 已保存="已保存" 原因在别处={(原因) => 原因 === 作废过还录红字话 || 原因 === 重开后红字话 || 原因 === 同号要核对话 || 原因.startsWith(同号要核对话) || 拒.原因在别处(原因)}>{存字}</SaveButton>}
        {缺 && <span className="muted pi-miss" role="status" data-testid="invoice-missing">还差：{还差.join("；")}</span>}
      </div>
    </div>
  );
}

/** 保存成功后等着传（或没传上）的附件：每张票各一项 */
type 待传项 = { k: string; id: string; file: File; 号: string; 状态: "传中" | "没传上"; 原因: string };

export function ProjectInvoiceCard({ 数据, 开票 }: { 数据: 发票卡数据; /** 财务板块开着才给 */ 开票?: 开票卡数据 }) {
  const 可对 = 开票?.能退 ? 开票.申请们.filter((a) => a.status === "待开") : undefined;
  const 卡名 = useCardName();
  const router = useRouter();
  const [问后果, 后果框] = useConsequence();
  const [新, set新] = useState<草稿 | null>(null);
  const [带入, set带入] = useState<File | null>(null);
  const [改中, set改中] = useState<{ id: string; 值: 草稿; 原: 原值 } | null>(null);
  // 新增时选的发票文件：保存成功后交给那张票的附件区自动上传（只传一次）；取消新增就不传
  const 选的文件 = useRef<File | null>(null);
  const [待传们, set待传们] = useState<待传项[]>([]);
  const 传中 = useRef(new Set<string>());
  const 待传序 = useRef(0);
  const 排好 = 发票排序(数据.发票们);
  const 有效数 = 数据.发票们.filter((i) => !i.已作废).length;
  const 录 = 数据.录金额;

  // 超开提醒（只提醒、不拦）：保存成功后随结果回来，摆在卡上，下一次操作前一直在
  const [超开话, set超开话] = useState<string | null>(null);
  async function 收(r: 提交结果) {
    if (r.ok) { set超开话(r.提醒 ?? null); router.refresh(); }
    else if (数据.红字 || r.error === 金额刚被改过话 || r.error === 整张刚被改过话) router.refresh();
    return r;
  }
  const 改待传 = (k: string, f: (x: 待传项) => 待传项 | null) => set待传们((l) => l.flatMap((x) => (x.k === k ? (f(x) ? [f(x) as 待传项] : []) : [x])));
  /** 拿到发票 id 就直接传附件（不等列表里出现这一行）；各张票各传各的，传不上留在卡上一句话 + 重试 */
  async function 传附件(项: 待传项, 重试 = false) {
    if (传中.current.has(项.k)) return;
    传中.current.add(项.k);
    改待传(项.k, (x) => ({ ...x, 状态: "传中", 原因: "" }));
    let 原因: string | null = null;
    // 重试前先问一下这张票上有没有同名同大小的附件：上次其实传上了、只是回包丢了，就算传成，不再传第二份
    if (重试) {
      try {
        const 列 = await 不算提交(列凭证Action, { invoiceId: 项.id });
        if (列.ok && 列.附件们.some((a) => a.name === 项.file.name && a.size === 项.file.size)) {
          传中.current.delete(项.k);
          改待传(项.k, () => null);
          router.refresh();
          return;
        }
      } catch { /* 查不了就照常传 */ }
    }
    const 不收 = 凭证不收说明(项.file.name, 项.file.type || 按扩展认(项.file.name)) ?? 超限说明(项.file.name, 项.file.size);
    if (不收) 原因 = 不收;
    else {
      try {
        const q = new URLSearchParams({ name: 项.file.name, invoiceId: 项.id });
        const res = await fetch(`/api/proof-attachments?${q}`, { method: "POST", headers: { "Content-Type": 项.file.type || 按扩展认(项.file.name) }, body: 项.file });
        if (!res.ok) 原因 = ((await res.json().catch(() => ({}))) as { error?: string }).error ?? "服务器没接住，请稍后再试";
      } catch { 原因 = "网络断了或服务器没响应"; }
    }
    传中.current.delete(项.k);
    if (原因 == null) { 改待传(项.k, () => null); router.refresh(); }
    else 改待传(项.k, (x) => ({ ...x, 状态: "没传上", 原因: 原因 as string }));
  }
  const [没录话, set没录话] = useState<string | null>(null);
  // 从财务的处理列表、通知点「录发票」过来（?askId=）：打开新增表单、选好那张申请，滚到发票卡。已经开着表单的不盖掉填的
  const 要录的 = (u: URL) => (数据.能写 ? 可对?.find((x) => x.id === u.searchParams.get("askId")) : undefined);
  useLinkFocus(发票卡落点, 数据.projectId, (u) => !!要录的(u) || 指着(u, 发票卡落点), (来) => {
    const a = 要录的(来);
    if (!a) return;
    set新((原) => 原 ?? 带申请(新草稿(数据.默认币), a));
    // 参数用掉就去掉：刷新、切页签回来不再自动打开。同页再点的，地址可能晚一步才换上，再清一次
    const 清 = () => {
      const u = new URL(window.location.href);
      if (!u.searchParams.has("askId")) return;
      u.searchParams.delete("askId");
      window.history.replaceState(window.history.state, "", u);
    };
    清();
    window.setTimeout(清, 900);
  });
  const 关新 = () => { if (带入) set没录话(`「${带入.name}」这张发票没录，文件也没存`); 选的文件.current = null; set带入(null); set新(null); };
  // 「上传附件」里选了「发票」的文件排在这里：卡空着（没开新增 / 改）就取下一张，打开新增表单、送去识别（T-0498）
  const 待录数 = useInvoiceQueue(数据.projectId);
  // 旧页面提交时提「附件要重新选」：新增里选着的发票文件（ref，撞上那刻现取）、排队待录和没传上的
  useEffect(() => 登记附件(() => (选的文件.current ? 1 : 0)), []);
  useHeldFiles(待录数 + 待传们.length);
  useEffect(() => {
    if (!待录数 || 新 || 改中 || !数据.能写) return;
    // 下一拍再取（不在 effect 本体里 setState）；卸载 / 状态又变了就作废
    const t = setTimeout(() => {
      const f = 取下一张发票(数据.projectId);
      if (!f) return;
      选的文件.current = f;
      set带入(f);
      set新(新草稿(数据.默认币));
      document.getElementById(发票卡落点)?.querySelector<HTMLButtonElement>('.proj-fold-btn[aria-expanded="false"]')?.click();
    }, 0);
    return () => clearTimeout(t);
  }, [待录数, 新, 改中, 数据.能写, 数据.projectId, 数据.默认币]);
  async function 问作废(i: 发票卡条) {
    let 照记 = false;
    await 问后果({
      题: "作废这张发票",
      补充: <b className="num pi-void-info">{[i.发票号码 ? `发票号码 ${i.发票号码}` : null, 录 ? 发票金额字(i) : null, 开票日字(i.invoiceDate)].filter((x): x is string => !!x).map((x, k) => <span key={k} className="pi-void-seg">{x}</span>)}</b>,
      后果: [
        { 标: "会发生", 话: "作废的发票不再计入已开票合计，留在列表最后（灰显），不能再改", 级: "警" },
        ...(i.整张单数 ? [{ 标: "会发生", 话: `这张发票分给了 ${i.整张单数} 单，这 ${i.整张单数} 单里的这张一起作废`, 级: "警" as const }] : []),
        { 标: "找不回", 话: "作废不能恢复，要恢复请重新录一张", 级: "危" },
      ],
      ...(数据.原因门槛
        ? { 填写: { 叫: "作废原因", 门槛: 数据.原因门槛, 来源: "发票作废" as const, 提示: `写清哪里开错了、接下来怎么处理，至少 ${数据.原因门槛.字} 个字`, 草稿键: `发票作废:${i.id}` } }
        : { 原因: { 选项: 发票作废原因选项, 叫: "作废原因", 其他: 原因其他设定 } }),
      是: "作废发票",
      做: async (原因) => {
        const r: 提交结果 = await 收(await 作废发票Action(i.id, 原因 ?? "", 照记));
        if (r.ok || !r.要问) return r;
        照记 = true;
        return { ...r, error: `${r.error}要作废就再点一次「作废发票」。` };
      },
    });
  }

  return (
    <Card title={计数题(卡名("发票"), 有效数)} data-testid="project-invoices-card">
      {录 && 数据.合计.length > 0 && (
        <div className="pi-sum" data-testid="invoice-sum">
          <span className="pi-k">合计</span>
          <span className="pi-sum-v">{数据.合计.map((x) => <b key={x.币种} className="num pi-amt" data-cur={x.币种}>{金额(x.数, x.币种)}</b>)}</span>
        </div>
      )}
      {超开话 && <div role="status" className="pi-check" data-testid="invoice-over-tip">{超开话}</div>}
      {数据.核对话 && <div role="status" className="pi-check" data-testid="invoice-check">{数据.核对话}</div>}
      {数据.发票们.length === 0 && <div className="pi-empty" role="status">还没有发票</div>}
      {排好.map((i) => {
        const 钮 = 发票行按钮(数据.能写, i.已作废, 数据.结算已确认);
        if (改中?.id === i.id) {
          return <div key={i.id} className="pi-row is-editing"><InvoiceForm 值={改中.值} 改={(v) => set改中({ ...改中, 值: v })} 原额={改中.原} 门槛={数据.原因门槛} 草稿键={`改发票金额:${i.id}`} 录金额={录} 能红={数据.红字} 存字="保存" 做={async (标记, 因, 照记) => {
            const r = await 收(await 改发票Action(i.id, { ...提交of(改中.值, 录, 标记), ...(录 ? { prevAmount: 改中.原.数, prevCurrency: 改中.原.币, prevInvoiceTotal: 改中.原.整 } : {}), ...(因 ? { amountReason: 因 } : {}), ...(照记 ? { redChecked: true } : {}) }));
            // 存成就关（同新增）：留着的话旧金额和原因都过期了，再存会误报「刚被别人改过」
            if (r.ok) set改中((c) => (c?.id === i.id ? null : c));
            return r;
          }} 取消={() => set改中(null)} /></div>;
        }
        return (
          <div key={i.id} className={`pi-row${i.已作废 ? " is-void" : ""}`} data-testid="invoice-row" data-status={i.已作废 ? "作废" : "有效"}>
            <div className="pi-line">
              <span className="pi-no" data-testid="invoice-no">{i.发票号码 ?? "—"}</span>
              {i.含订单数 != null && <span className="pi-cur" data-testid="invoice-multi">含 {i.含订单数} 单</span>}
              {录 && <span className="num pi-amt">{发票金额字(i)}</span>}
              {(i.票种 || i.税点 != null) && <span className="pi-cur" data-testid="invoice-kind">{[i.票种, i.税点 != null && `${i.税点}%`].filter(Boolean).join(" ")}</span>}
              {i.还差 != null && !i.已作废 && <span className="pi-cur" data-testid="invoice-unsplit">还差 {金额(i.还差, i.currency)} 没分</span>}
              <span className="pi-cur">{i.currency}</span>
              <span className="pi-date">{开票日字(i.invoiceDate)}</span>
              <span className="pi-by">{i.登记人 ?? "—"}</span>
              <span className="pi-st">{i.已作废 ? "已作废" : "有效"}</span>
              {(钮.改 || 钮.作废) && (
                <span className="pi-ops">
                  {钮.改 && <Button type="link" size="small" data-testid="invoice-edit" onClick={() => { 关新(); set改中({ id: i.id, 值: 草稿of(i, 数据.红字), 原: { 数: i.amount, 币: i.currency, 号: i.发票号码, 整: i.整张票金额 } }); }}>改</Button>}
                  {钮.作废 && <Button type="link" size="small" danger data-testid="invoice-void" onClick={() => void 问作废(i)}>作废</Button>}
                </span>
              )}
            </div>
            {i.已作废 && (
              <div className="pi-why" data-testid="invoice-void-why">作废原因：{i.作废原因 ?? "—"}{i.作废人 ? `（${i.作废人}）` : ""}</div>
            )}
            {录 && !i.已作废 && i.改金额 && (
              <div className="pi-why" data-testid="invoice-change-why">改金额原因：{i.改金额.原因}（{i.改金额.人}，{改金额字(i.改金额, i.含订单数 != null)}）</div>
            )}
            {i.原件找财务 && <div className="pi-why" data-testid="invoice-file-ask">这张票涉及几位负责人的单，原件请找财务要</div>}
            <ProofFiles 挂={{ invoiceId: i.id }} projectId={数据.projectId} 数={i.附件数} 能传={钮.传附件} 名="附件" />
          </div>
        );
      })}
      {数据.结算已确认 && 数据.能写 && <div role="status" className="pi-lock" data-testid="invoice-confirmed-tip">结算已确认：发票不能直接改，要改请把原发票作废，再新增一张。</div>}
      {数据.锁话 && <div role="status" className="pi-lock" data-testid="invoice-lock">{数据.锁话}</div>}
      {数据.能写 && !新 && !改中 && <Button className="pi-add" data-testid="invoice-add" onClick={() => { 选的文件.current = null; set新(新草稿(数据.默认币)); }}>新增发票</Button>}
      {数据.能写 && 新 && (
        <InvoiceForm 项目={数据.projectId} 申请们={可对} 值={新} 改={set新} 录金额={录} 能红={数据.红字} 存字="保存" 识别用={数据.识别开} 默认币={数据.默认币} 带入={数据.识别开 ? 带入 : null} 换文件={(f) => { 选的文件.current = f; }}
          做={async (标记, _因, 照记) => {
            const 文件 = 选的文件.current;
            const r = await 收(await 建发票Action(数据.projectId, { ...提交of(新, 录, 标记), ...(照记 ? { redChecked: true } : {}) }));
            if (r.ok) {
              const id = (r as { id?: string }).id;
              选的文件.current = null; set带入(null); set新(null);
              if (文件) {
                const 项: 待传项 = { k: id ?? `无号${++待传序.current}`, id: id ?? "", file: 文件, 号: 新.号.trim(), 状态: "传中", 原因: "" };
                set待传们((l) => [...l, 项]);
                if (id) void 传附件(项); else set待传们((l) => l.map((x) => (x.k === 项.k ? { ...x, 状态: "没传上", 原因: "没拿到这张发票的编号，请在这张发票上点「传附件」" } : x)));
              }
            }
            return r;
          }}
          取消={关新} />
      )}
      {数据.能写 && 新 && 带入 && !数据.识别开 && <div className="muted pi-handoff" role="status" data-testid="invoice-handoff-note">已带上文件「{带入.name}」，保存发票后自动作为附件上传</div>}
      {数据.能写 && 待录数 > 0 && (
        <div className="muted pi-handoff" role="status" data-testid="invoice-queue-left">还有 {待录数} 张待录<Button type="link" size="small" data-testid="invoice-queue-clear" onClick={() => { 清发票队(数据.projectId); set没录话(`剩下的 ${待录数} 张发票都没录，文件也没存`); }}>都不录了</Button></div>
      )}
      {没录话 && !新 && <div className="muted pi-handoff" role="status" data-testid="invoice-skip-note">{没录话}</div>}
      {待传们.some((x) => x.状态 === "传中") && (
        <div role="status" className="pi-attach-pending pf-err is-busy" data-testid="invoice-attach-uploading">
          {待传们.filter((x) => x.状态 === "传中").map((x) => (
            <div key={x.k} data-testid="invoice-attach-uploading-item">发票{x.号 ? `「${x.号}」` : ""}的附件上传中：{x.file.name}</div>
          ))}
        </div>
      )}
      {待传们.some((x) => x.状态 === "没传上") && (
        <div role="alert" className="pi-attach-pending pf-err" data-testid="invoice-attach-pending">
          {待传们.filter((x) => x.状态 === "没传上").map((x) => (
            <div key={x.k} data-testid="invoice-attach-pending-item">
              <span>发票{x.号 ? `「${x.号}」` : ""}的附件还没传上：{x.file.name}（{x.原因}）</span>
              {x.id && <Button type="link" size="small" data-testid="invoice-attach-retry" onClick={() => void 传附件(x, true)}>重试</Button>}
              <Button type="link" size="small" data-testid="invoice-attach-drop" onClick={() => 改待传(x.k, () => null)}>不用传了</Button>
            </div>
          ))}
        </div>
      )}
      {后果框}
    </Card>
  );
}

/** 已开票金额那一格有有效发票时的只读样子：金额是发票合计；点一下跳到发票卡（不许两处各改各的） */
export function 已开票只读格({ 金额字, 跳 }: { 金额字: string; 跳: () => void }) {
  return (
    <span className="pi-cell">
      <span className="num pi-amt">{金额字}</span>
      <Button type="link" size="small" className="pi-jump" data-testid="invoiced-cell-jump" aria-label="已开票金额取自发票合计，去发票卡" onClick={跳}>取自发票</Button>
    </span>
  );
}
