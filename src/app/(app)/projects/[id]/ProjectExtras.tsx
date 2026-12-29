"use client";

import type { 原因门槛 } from "@/lib/enterprise/reason-text";
import { useMemo, useState, type ReactNode } from "react";
import { useCardName } from "./card-names";
import { 计数题 } from "./ProjectFold";
import { useRouter } from "next/navigation";
import { Button, Card, Input, InputNumber, Select, Space } from "antd";
import { useFormDraft } from "@/components/FormDraft";
import { WhyOff } from "@/components/SchemeC";
import { 金额重填话 } from "@/lib/disabled-why";
import AmountInput, { 金额认不出 } from "@/components/AmountInput";
import AttachmentsPanel from "@/components/AttachmentsPanel";
import FollowAttachments from "@/components/FollowAttachments";
import { 附件上限字节, 读大小, type 附件 } from "@/lib/attachment-rules";
import DatePicker from "@/components/BusinessDatePicker";
import SaveButton from "@/components/SaveButton";
import CountUp from "@/components/CountUp";
import { useConsequence } from "@/components/ConsequenceDialog";
import { 未选占位, 不填项, 去不填, 去多选不填, type 项目画像键 } from "@/lib/enterprise/dict-kinds";
import { 币种选项, 金额, 合计文字, 按币种合计, 默认币种, 是币种 } from "@/lib/currency";
import { dayjs, fmtMonthDayTime } from "@/lib/utils";
import { 减退款, 待确认字, type 已退款 } from "@/lib/project/payment-pct"; import { 钱字 } from "./money-cell";
import type { 回款 } from "@/lib/project/payment-db";
import { 还应收, 回款少于应收, type 应收依据 } from "@/lib/project/payment-hint";
import { 改项目画像Action, 撤回补画像Action } from "../actions";
import ProfileUndoList from "@/components/ProfileUndoList";
import type { 项去向 } from "@/lib/project/profile-receipts";
import type { 撤销指引 } from "@/lib/project/profile-undo-hint";
import ProjectInlineField from "./ProjectInlineField";
import { 记回款, 删回款 } from "../payment-actions";
import type { 归份卡数据 } from "@/lib/project/finance-board/pay-part-db";
import type { 归哪份 } from "@/lib/project/finance-board/money";
import { PayPartPick, PayPartTag } from "./finance/PayPart";
import { 问同款回款再记, 没记话 } from "@/components/pay-dup-confirm";
import { useReceiptShot } from "./finance/ReceiptShot";
import { PayFxLine, PayFxSum } from "./PaymentFx"; import { 原因上限 } from "@/lib/project/payment-fx"; import { useLinkFocus, 指着 } from "@/lib/link-focus"; import { PayCheckState } from "./PayCheckState"; import { 到账落点, 待我确认的回款 } from "./finance/pay-wait";
import { PayProof, PayRevokeOnly } from "./PayProof"; import { BankFee } from "./BankFee";
import { 回款凭证按钮, type 凭证卡数据, type 回款凭证数据 } from "@/lib/project/proof-card";
import { 可选类型 } from "@/lib/project/attach-kind-rules";
import { ProjectAttachUpload } from "./ProjectAttachUpload";
import { AttachKindChange } from "./AttachKindChange";
import { 动作出错话 } from "@/lib/stale-deploy";

/** 项目画像（企业版 P11）：各项字典（10-31 起十二项，见 项目画像项）（所在地、级别在编辑项目框里改）。选项 = 启用着的 + 这个项目已经存着、后来停用的（不然下拉里显示不出来） */
export type 项目画像 = {
  项们: { 键: 项目画像键; 名: string; 多选: boolean; 选项: string[] }[];
  值: Partial<Record<Exclude<项目画像键, "productNeeds">, string | null>> & { productNeeds: string[] };
  /** AI 补画像记录（D2，新到旧，最多 50 条）：没补过 = 没有这一格。本人 = 确认写入的是我（才有退回 / 撤销） */
  补记录们?: { 号: string; at: string; 谁名: string; 本人: boolean; 可撤: boolean; 画像项: { 键: string; 名: string; 旧文: string; 新文: string }[]; 项态: Record<string, 项去向>; 指引: 撤销指引; 客户: string }[];
};

type 单选画像键 = Exclude<项目画像键, "productNeeds">;
/** 行内样式只减不增（tests/inline-style-cap.test.ts）：新加的写在组件外 */
const 满宽样: React.CSSProperties = { width: "100%" };
const 流水样: React.CSSProperties = { width: 160 };
/** 画像填了几项（卡头「已填 N / 12」，D5 · M11-a）：多选的有一个就算，单选的有值算 */
export function 画像已填(画像: 项目画像, 值: 项目画像["值"] = 画像.值): number {
  return 画像.项们.filter((项) => (项.多选 ? (值.productNeeds ?? []).length > 0 : !!值[项.键 as 单选画像键])).length;
}

/** 没选的项写灰字「—」（10-31 是「暂未确认」，11-04 用户统一改「—」；和输入框占位同色），只是显示：库里还是空，统计、筛选照旧按空算 */
const 空 = <span className="unconfirmed" style={{ color: "var(--empty-fg)" }}>{未选占位}</span>;

/**
 * 「项目画像」卡：能改的人改一项存一项（下拉选了就存），不能改的只看。
 * 存失败（选项刚被停用、没权限了）提示原因并回到存之前的样子
 */
export function ProjectProfileCard({ projectId, 画像, 能改 }: { projectId: string; 画像: 项目画像; 能改: boolean }) {
  const router = useRouter();
  const [值, set值] = useState(画像.值);
  // 存的结果写在卡底下（原型 g.notice：不弹顶部提示）：没存上的原因（alert）、或这次存完自动推进到哪（status）
  const [话, set话] = useState<{ 错: boolean; 字: string } | null>(null);
  // AI 补画像记录默认只露最近 1 条，其余点「展开更多」
  const [展开记录, set展开记录] = useState(false);
  // 服务端刷新后（别人改了、自己存完 router.refresh）跟着新值走；渲染时比上一次的，不用 effect
  const [上次, set上次] = useState(画像);
  if (画像 !== 上次) {
    set上次(画像);
    set值(画像.值);
  }

  /*
    设计语言 D5 · M11（用户 11-21 按推荐定）：画像和项目资料一样「看 → 点了改」——平时一行字（没填「—」），
    点一行（或行尾铅笔）就地展开下拉（defaultOpen，点的次数和原来常开下拉一样），单选选了就存、多选点别处存、Esc 还原；
    卡头写「已填 N / 12」
  */
  const 存一项 = async (patch: Parameters<typeof 改项目画像Action>[1]): Promise<string | null> => {
    set话(null);
    try {
      const r = await 改项目画像Action(projectId, patch);
      if (!r.ok) return r.error;
      if ("自动推到" in r && r.自动推到?.length) set话({ 错: false, 字: `必填齐了，自动推进到 ${r.自动推到.join(" → ")}` });
      router.refresh();
      return null;
    } catch (出错) {
      return 动作出错话(出错, "没存上，请稍后再试");
    }
  };
  const 字 = (v: string): ReactNode => <span className="proj-one" title={v}>{v}</span>;
  return (
    <Card title={<span className="card-t-count">项目画像<span className="card-count" data-testid="profile-count">已填 {画像已填(画像, 值)} / {画像.项们.length}</span></span>}>
      <div className="proj-profile is-look">
        {画像.项们.map((项) => (
          <div key={项.键} className="proj-profile-row">
            <span className="proj-profile-key">{项.名}</span>
            {项.多选 ? (
              <ProjectInlineField<string[]>
                名={项.名}
                值={值.productNeeds ?? []}
                能改={能改}
                显示={(v) => (v.length ? 字(v.join("、")) : 空)}
                存={async (v) => {
                  const 话 = await 存一项({ productNeeds: v });
                  if (!话) set值((s) => ({ ...s, productNeeds: v }));
                  return 话;
                }}
                编辑器={({ 草稿, set草稿, 忙: 存着 }) => (
                  <Select
                    mode="multiple"
                    aria-label={项.名}
                    autoFocus
                    defaultOpen
                    style={满宽样}
                    placeholder={未选占位}
                    allowClear
                    disabled={存着}
                    value={草稿}
                    // 第一项「—」：勾了就全清空，回到没填（11-04）
                    options={[不填项, ...项.选项.map((x) => ({ value: x, label: x }))]}
                    onChange={(选: string[]) => set草稿(去多选不填(选))}
                  />
                )}
              />
            ) : (
              <ProjectInlineField<string | null>
                名={项.名}
                值={值[项.键 as 单选画像键] ?? null}
                能改={能改}
                显示={(v) => (v ? 字(v) : 空)}
                存={async (v) => {
                  const k = 项.键 as 单选画像键;
                  const 话 = await 存一项({ [k]: v });
                  if (!话) set值((s) => ({ ...s, [k]: v }));
                  return 话;
                }}
                编辑器={({ 草稿, 提交, 忙: 存着 }) => (
                  <Select
                    aria-label={项.名}
                    autoFocus
                    defaultOpen
                    style={满宽样}
                    placeholder={未选占位}
                    allowClear
                    showSearch
                    optionFilterProp="label"
                    disabled={存着}
                    value={草稿 ?? undefined}
                    // 第一项「—」：选了就清空，回到没填
                    options={[不填项, ...项.选项.map((x) => ({ value: x, label: x }))]}
                    onChange={(选?: string) => 提交(去不填(选))}
                  />
                )}
              />
            )}
          </div>
        ))}
      </div>
      {!!画像.补记录们?.length && (
        <div className="proj-profile-ai" data-testid="profile-last-ai">
          {(展开记录 ? 画像.补记录们 : 画像.补记录们.slice(0, 1)).map((r) => (
            <div key={r.号} className="proj-profile-ai-rec" data-testid="profile-ai-rec">
              <span className="muted">
                AI 补画像 · {fmtMonthDayTime(r.at)}{r.本人 ? "" : ` · ${r.谁名}确认`} · {r.画像项.map((x) => x.名).join("、")}
              </span>
              <ProfileUndoList key={`${r.号}:${JSON.stringify(r.项态)}`} 号={r.号} projectId={projectId} 画像项={r.画像项} 项态={r.项态} 能撤={r.本人 && r.可撤 && 能改} 撤回={撤回补画像Action} 指引={r.指引} 客户={r.客户} />
            </div>
          ))}
          {画像.补记录们.length > 1 && (
            <button type="button" className="cli-link proj-profile-ai-more" data-testid="profile-ai-more" aria-expanded={展开记录} onClick={() => set展开记录((v) => !v)}>
              {展开记录 ? "收起" : `展开更多（${画像.补记录们.length - 1}）`}
            </button>
          )}
        </div>
      )}
      {话 && (话.错 ? <div role="alert" className="cd-task-err">{话.字}</div> : <div role="status" className="cd-transfer-sent">{话.字}</div>)}
    </Card>
  );
}

/** 挂在一条沟通上的附件（F-项目-18）：来源 = 「谁 · 什么时候 · 头几个字」（lib/project/detail-search.ts 沟通来源） */
export type 沟通附件组 = { followUpId: string; 来源: string; 附件: 附件[] };
type 项目附件格 = "合同" | "方案" | "验收报告" | "其它";
/**
 * 格的顺序和提示（F-042，P-界面-59）：项目方案、合同附件两格各写一句放什么，方案在上（合同格那句「放上面」指它）；
 * 11-23 用户：这两格不再单独框成卡里套卡，和下面验收报告、其它附件同一种写法（细线隔开），只多一行提示；
 * 判必填照旧各认各的格（M-必填-06 认「方案」、M-必填-09 认「合同」），这里只管摆法
 */
const 附件格们: [项目附件格, string, string?][] = [
  ["方案", "项目方案", "节点要求的方案放这里"],
  ["合同", "合同附件", "放合同、补充协议；方案放上一格"],
  ["验收报告", "验收报告"],
  ["其它", "其它附件"],
];

/**
 * 「项目附件」一块（企业版 P11；F-项目-18 起合成一块）：项目方案 / 合同附件 / 验收报告（M-必填-11）/ 其它附件各一格（分类 = Attachment.tag），
 * 方案、合同两格带一句提示（F-042；11-23 起不单独框，和别的格同一种写法）；每格挂 data-att-cell，黄框里点附件类必填滚到这一格亮一下（ProjectFillRequired.tsx 定位到附件格），
 * 看得到项目就能看、能改项目才能传和删（接口 api/attachments/access.ts 认项目）；
 * 最后一格「沟通附件」把各条沟通上的截图、录音收过来，每组写明来自哪条沟通（去看 = 跳到那条），这里只看、下载，传和删回那条沟通上
 */
export function ProjectAttachmentsCard({ projectId, 起始个数, 只读, 沟通们, 去看, 凭证, 回款们 }: {
  /** 凭证开着才有（财务管理 + 凭证开关）；回款们 = 这个项目的回款，选「回款凭证」时挑是哪一笔（T-0498） */ 凭证?: 凭证卡数据 | null; 回款们?: 回款[];
  projectId: string; 起始个数: Omit<Record<项目附件格, number>, "验收报告"> & { 验收报告?: number; 外贸?: boolean }; 只读: boolean; 沟通们: 沟通附件组[]; 去看?: (followUpId: string) => void;
}) {
  // 传完、删完刷新项目：节点必填（合同、方案、验收报告）和页上别处跟着变；这一格的列表自己已经更新了（AttachmentsPanel）
  const router = useRouter();
  const [个数, set个数] = useState<Record<项目附件格, number>>({ 合同: 起始个数.合同, 方案: 起始个数.方案, 验收报告: 起始个数.验收报告 ?? 0, 其它: 起始个数.其它 });
  // AttachmentsPanel 拿 on个数 当 effect 依赖：每格一个稳定的回调
  const 记个数 = useMemo(
    () => Object.fromEntries(附件格们.map(([k]) => [k, (n: number) => set个数((x) => (x[k] === n ? x : { ...x, [k]: n }))])) as Record<项目附件格, (n: number) => void>,
    [],
  );
  // 「上传附件」选类型（T-0498）：一块一个，传完各格重读（版本号换了就重挂）；回款凭证 / 发票两类按那边服务端算好的旗
  const [版本, set版本] = useState(0);
  const 可传回款们 = (回款们 ?? []).filter((x) => 凭证 && 回款凭证按钮(凭证.回款.各笔[x.id], 凭证.回款).传凭证).map((x) => ({ id: x.id, 字: `${dayjs(x.paidAt).format("YYYY-MM-DD")} · ${金额(x.amount, x.currency)}` }));
  // 只读的人（财务名单里的）只多「回款凭证」「发票」两类，没有合同 / 方案 / 验收 / 其它，也没有「改类型」；服务端权限不变
  const 类型们 = 可选类型({ 凭证开: !!凭证, 能传回款凭证: !!凭证?.回款.能传, 能录发票: !!凭证?.发票卡.能写 }, 只读);
  // 传完 / 改完类型：只让各格重读列表（信号变了才读），不整格重挂，正在传的进度不丢
  const 换格 = () => { set版本((v) => v + 1); router.refresh(); };
  const [推话, set推话] = useState<string | null>(null);
  const 改完 = (推到?: string[]) => { set推话(推到?.length ? `必填齐了，自动推进到 ${推到.join(" → ")}` : null); 换格(); };
  const 沟通个数 = 沟通们.reduce((n, g) => n + g.附件.length, 0);
  const 合计 = 个数.合同 + 个数.方案 + 个数.验收报告 + 个数.其它 + 沟通个数;
  // 设计语言 D5 · M11-b：「上传」挪到各格小标题右边、「单个最多 20 MB」整卡写一次、每格能拖进来
  return (
    <Card title={计数题("项目附件", 合计)} className="proj-att-card" data-testid="project-attachments">
      {类型们.length > 0 && <ProjectAttachUpload 说明={`选一个或多个文件，再给每个文件选类型；单个最多 ${读大小(附件上限字节)}；能拖进各格，也可以直接粘贴截图`} projectId={projectId} 类型们={类型们} 回款们={可传回款们} 完成={换格} />}
      {推话 && <div role="status" className="akind-said" data-testid="attach-kind-change-said">{推话}</div>}
      {附件格们.map(([k, 名, 提示]) => (
        <section key={k} className="proj-att-sec" aria-label={名} data-paste-scope="" data-att-cell={k}>
          <AttachmentsPanel 归属={{ projectId }} 分类={k} 只读={只读} on个数={记个数[k]} 紧凑 on变了={() => router.refresh()} 小标题={`${名}（${个数[k]}）`} 提示={k === "合同" && 起始个数.外贸 ? "放 PI、合同、补充协议" : 提示} 刷新信号={版本} 行尾={只读 ? undefined : (a) => <AttachKindChange id={a.id} 当前={k} projectId={projectId} 完成={改完} />} />
        </section>
      ))}
      <section className="proj-att-sec" aria-label="沟通附件">
        <div className="proj-att-h">沟通附件（{沟通个数}）</div>
        {沟通们.length === 0 ? (
          <div className="muted">沟通上还没有截图、录音</div>
        ) : (
          沟通们.map((g) => (
            <div key={`${g.followUpId}-${g.附件.map((a) => a.id).join(",")}`} className="proj-att-from" data-testid="follow-att-group">
              <div className="proj-att-src">
                来自沟通：
                {去看
                  ? <Button type="link" size="small" className="proj-att-link" title={g.来源} onClick={() => 去看(g.followUpId)}>{g.来源}</Button>
                  : <span title={g.来源}>{g.来源}</span>}
              </div>
              <FollowAttachments followUpId={g.followUpId} 附件={g.附件} 能传={false} />
            </div>
          ))
        )}
      </section>
    </Card>
  );
}

/**
 * 「回款」卡（2026-10-31，迁移 100）：一笔一行（时间、币种、金额），上面写当前回款（按币种加，不换汇）。
 * 只加、删：记错了删掉重记。能改 = 能改这个项目；字段权限「商机金额」锁了的，服务端拦并回一句人话
 */
export function ProjectPaymentsCard({ projectId, 回款们, 已退, 能改, 默认: 默认币, 合同, 汇率能改, 凭证, 撤销入口, 撤销门槛, 归份, 结算已确认 }: { 结算已确认?: boolean; 撤销门槛?: 原因门槛; 归份?: 归份卡数据; projectId: string; 回款们: 回款[]; 已退?: 已退款[]; 能改: boolean; 默认?: string; 合同?: 应收依据 | null; 汇率能改?: boolean; 凭证?: 回款凭证数据; 撤销入口?: string[] }) {
  const 卡名 = useCardName();
  const router = useRouter();
  useLinkFocus("project-payments-fold", projectId, (u) => 指着(u, "project-payments-fold")); // 财务待办「去补汇率」点进来
  useLinkFocus(到账落点, projectId, (u) => 指着(u, 到账落点)); // 「财务办理」的「去确认」
  const 首待 = 待我确认的回款(回款们, 凭证)[0]?.id;
  // 删 / 记只认这一个：能改项目的人，或服务端按「财务名单 + 凭证开着」算好的 能管回款；不放宽 能改（汇率、提示等别处仍只看 能改）
  const 管回款 = 能改 || !!凭证?.能管回款;
  const [问后果, 后果框] = useConsequence();
  const [日, set日] = useState<string | null>(dayjs().format("YYYY-MM-DD"));
  const [币, set币] = useState(默认币 ?? 默认币种);
  const [数, set数] = useState<number | null>(null);
  /** 收哪一样：没手选就跟服务端给的默认走；两样都欠时默认空着 */
  const [手选, set手选] = useState<归哪份 | null>(null);
  const 份 = 归份 ? 手选 ?? 归份.默认 : null;
  /** 自动推进了几步：记完在卡里就地说一句（不弹顶部提示） */
  const [推到, set推到] = useState<string[] | null>(null);
  // 取不到汇率存不进（T-1138）：有手填权限的在这里填汇率和原因；手填的数只跟这一天这个币种，换了就清掉
  const [缺率, set缺率] = useState<{ 日: string | null; 币: string } | null>(null);
  const [手率, set手率] = useState<number | null>(null);
  const [手因, set手因] = useState("");
  const [换话, set换话] = useState<string | null>(null);
  // 渲染中比对：下拉、日期框、截图「用这个」、草稿带回都走得到
  if (缺率 && (缺率.日 !== 日 || 缺率.币 !== 币)) {
    // 换成人民币不用汇率，不说；换成别的外币，框收起了，要再点一次记一笔才出来
    if (手率 !== null || 手因) set换话(币 === 默认币种 ? null : `${[缺率.币 !== 币 && "币种", 缺率.日 !== 日 && "到账日"].filter(Boolean).join("和")}换了，汇率要重填${缺率.币 !== 币 ? "，再点一次「记一笔」" : ""}`);
    set缺率(null); set手率(null); set手因("");
  }
  const 要手填 = !!汇率能改 && !!缺率;
  // 财务板块开着：回单流水号、付款方（可空）；流水号在别处用过，记完黄字提示、不拦
  const 板块 = !!凭证?.板块;
  const [流水, set流水] = useState("");
  const [付款方, set付款方] = useState("");
  const [重号, set重号] = useState<string | null>(null);
  // 到账截图认金额（T-1182）：只给建议，点了才填；还要能记回款也能传凭证
  const 截图 = useReceiptShot({ projectId, 开: !!凭证?.到账截图 && 板块 && 管回款 && !!凭证.能传, 数, set数, 币, set币, 日, set日 });
  const 稿 = useFormDraft({ 键: `记回款:${projectId}`, 开: 板块 && 管回款, 值: { 框: 数 != null || 流水 || 付款方 ? { 数, 流水, 付款方, 币, 日, 手选 } : null }, 带回: ({ 框 }) => {
    if (框 === undefined) return;
    截图.丢();
    set数(框?.数 ?? null); set流水(框?.流水 ?? ""); set付款方(框?.付款方 ?? ""); set手选(框?.手选 ?? null);
    set日(框 ? 框.日 : dayjs().format("YYYY-MM-DD"));
    // 草稿里的币种现在选不了：留空让人重选，不换成默认币
    set币(!框 ? 默认币 ?? 默认币种 : 是币种(框.币) ? 框.币 : "");
  } });
  const 净 = 减退款(回款们, 已退);
  const 各币合计 = 按币种合计(净, (x) => x.amount, (x) => x.currency);
  const 合计 = 回款们.length ? 合计文字(各币合计) : "还没有回款";
  /** 只有一种币：记一笔 / 删一笔后合计从旧数滚到新数（原型 dt.pay「数字滚到位」）；多种币各写各的，不滚 */
  const 单币 = 各币合计.length === 1 ? 各币合计[0] : null;
  // 录的这笔少于「合同金额 − 已回」就黄字提示一句，不拦「记一笔」（A5-4）
  const 少了 = 回款少于应收(数, 币, 还应收(合同, 回款们));

  /** 记一笔（dt.pay）：成了 / 没成都写在按钮里（SaveButton），不弹顶部提示；自动推进了在卡里说一句 */
  async function 记() {
    if (!日 || !数 || !币) return { ok: false, error: "先填回款时间、币种和金额" };
    const 交 = { paidAt: 日, currency: 币, amount: 数, ...(份 ? { part: 份 } : {}), ...(板块 ? { receiptNo: 流水, payerName: 付款方 } : {}), ...(要手填 && 手率 ? { fxRate: 手率, fxReason: 手因 } : {}) };
    const r = await 问同款回款再记(问后果, (照记) => {
      if (照记) return 记回款(projectId, { ...交, 照记 });
      return 记回款(projectId, 交);
    });
    // 选了不记：列表可能是旧的（别人刚记的那笔还没出来），刷新一下；填的留着
    if (!r) { router.refresh(); return { ok: false, error: 没记话 }; }
    if (!r.ok) { if ("缺汇率" in r && r.缺汇率) { set缺率({ 日, 币 }); set换话(null); } if (板块) router.refresh(); return r; }
    set缺率(null);
    set换话(null);
    set手率(null);
    set手因("");
    稿.存好了();
    if (r.id) await 截图.传(r.id);
    set重号("提醒" in r && r.提醒 ? r.提醒 : null);
    set流水("");
    set付款方("");
    set推到("自动推到" in r && r.自动推到?.length ? r.自动推到 : null);
    set数(null);
    set手选(null);
    router.refresh();
  }

  /** 删一笔（dt.pay，P-界面-40 后果框）：框里写明哪一笔、删了回款合计变成多少；硬删找不回 */
  async function 问删(x: 回款) {
    const 剩 = 回款们.filter((y) => y.id !== x.id);
    const 删后 = 剩.length ? 合计文字(按币种合计(减退款(剩, 已退), (y) => y.amount, (y) => y.currency)) : "没有回款";
    await 问后果({
      题: "删掉这笔回款",
      补充: <b className="num pay-del-num">{dayjs(x.paidAt).format("YYYY-MM-DD")} · {金额(x.amount, x.currency)}</b>,
      后果: [
        { 标: "会发生", 话: <>当前回款从 {合计} 变成 {删后}</>, 级: "警" },
        { 标: "找不回", 话: "删了不能恢复，只能重记", 级: "危" },
      ],
      是: "删掉这笔回款",
      做: async () => {
        const r = await 删回款(x.id);
        if (!r.ok) return r;
        router.refresh();
      },
    });
  }

  const 待确认 = 待确认字(回款们);
  const 合计字 = (
    <b className="pd-pay-total" style={{ overflowWrap: "anywhere" }}>{单币
      ? <CountUp 值={单币.合计} 记号={`pay:${projectId}:${单币.币种}`} 只滚变化 格式={(n) => 金额(Number.isInteger(单币.合计) ? Math.round(n) : Math.round(n * 100) / 100, 单币.币种)} />
      : 合计}</b>
  );
  return (
    <Card title={计数题(卡名("回款"), 回款们.length)}>
      {/* 卡片改进：「当前回款」和项目资料同一套字段行（标签 68 列、值离卡左 92） */}
      <div className="proj-info-row pd-pay-sum"><span className="proj-info-k">当前回款</span>{合计字}{待确认 && <span className="muted pay-pending" data-testid="pay-pending">{钱字(`其中待确认 ${待确认}`)}</span>}{已退 && <span className="muted" data-testid="pay-refunded">　已退 {合计文字(按币种合计(已退, (x) => x.amount, (x) => x.currency))}</span>}</div>
      <PayFxSum 们={净.slice(0, 回款们.length) as 回款[]} />
      {回款们.map((x) => (
        <div key={x.id} id={x.id === 首待 ? 到账落点 : undefined} className="pd-pay-row">
          <span style={{ color: "var(--text-muted)" }}>{dayjs(x.paidAt).format("YYYY-MM-DD")}</span>
          <span>{金额(x.amount, x.currency)}</span><PayCheckState x={x} 确认行在={!!凭证} />
          {管回款 && (!凭证 || 回款凭证按钮(凭证.各笔[x.id], 凭证).删回款 ? <Button type="link" size="small" danger onClick={() => void 问删(x)}>删除</Button> : !凭证.能撤销 && <span className="muted" data-testid="pay-undo-hint">记错了，请系统管理员撤销确认</span>)}
          <PayFxLine x={x} 能改={!!汇率能改 && (!凭证 || 回款凭证按钮(凭证.各笔[x.id], 凭证).改汇率)} />
          {归份 && <PayPartTag id={x.id} 归份={归份} />}
          {(x.receiptNo || x.payerName) && <div className="proj-one pay-receipt muted" style={满宽样} data-testid="pay-receipt">{[x.receiptNo && `流水号 ${x.receiptNo}`, x.payerName && `付款方 ${x.payerName}`].filter(Boolean).join(" · ")}</div>}
          {凭证?.各笔[x.id]?.重号话 && <div role="status" className="pay-short-hint" style={满宽样}>{凭证.各笔[x.id].重号话}</div>}
          {x.currency !== "CNY" && 凭证?.各笔[x.id]?.已确认 && <BankFee paymentId={x.id} 币种={x.currency} 现={x.bankFee ?? null} 能记={!!凭证.板块 && !凭证.平台单 && 凭证.能确认 && !结算已确认} />}
          {凭证 && <PayProof 有手续费={!!x.bankFee} paymentId={x.id} 有汇率={x.fxRate != null} projectId={projectId} 凭证={凭证} 金额字={金额(x.amount, x.currency)} 结算已确认={结算已确认} />}
          {!凭证 && 撤销入口?.includes(x.id) && <PayRevokeOnly 结算已确认={结算已确认} 门槛={撤销门槛} paymentId={x.id} 金额字={金额(x.amount, x.currency)} />}
        </div>
      ))}
      {管回款 && (
        <Space wrap style={{ marginTop: 8 }}>
          <DatePicker aria-label="回款时间" allowClear={false} value={日 ? dayjs(日, "YYYY-MM-DD") : null} onChange={(v) => { 截图.碰("日"); set日(v ? v.format("YYYY-MM-DD") : null); }} />
          <Select aria-label="回款币种" showSearch optionFilterProp="label" style={{ width: 130 }} placeholder="请选币种" value={币 || undefined} options={币种选项()} onChange={(v: string) => { 截图.碰("币"); set币(v); }} />
          <AmountInput aria-label="回款金额" min={0.01} max={1e12} precision={2} placeholder="回款金额" style={{ width: 160 }} currency={币} value={数} onChange={(v) => { 截图.碰("数", v !== null); set数(v); }} />
          {归份 && <PayPartPick 归份={归份} 值={份} 改={set手选} />}
          {板块 && <Input aria-label="回单流水号" placeholder="回单流水号" maxLength={80} style={流水样} value={流水} onChange={(e) => set流水(e.target.value)} />}
          {板块 && <Input aria-label="付款方" placeholder="付款方" maxLength={100} style={流水样} value={付款方} onChange={(e) => set付款方(e.target.value)} />}
          <WhyOff why={金额认不出(数) ? 金额重填话 : !日 ? "先选回款时间" : !币 ? "先选币种" : !数 ? "先填回款金额，才能记" : !!归份 && !份 && "先选这笔收原来的还是收新加的"}><SaveButton disabled={!日 || !币 || !数 || 金额认不出(数) || (!!归份 && !份)} 做={记} 原因在别处={(因) => 因 === 没记话} 已保存="已记下">记一笔</SaveButton></WhyOff>
        </Space>
      )}
      {管回款 && 换话 && 币 !== 默认币种 && <div role="status" className="pay-short-hint">{换话}</div>}
      {管回款 && 要手填 && (
        <div className="pay-fx-form" data-testid="pay-fx-new">
          <InputNumber aria-label="汇率（1 单位外币折多少人民币）" placeholder="1 单位外币折多少元" min={0.0001} max={1000} precision={6} controls={false} value={手率} onChange={(v) => set手率(typeof v === "number" ? v : null)} />
          <Input aria-label="手填汇率的原因" placeholder="原因（必填）" maxLength={原因上限} value={手因} onChange={(e) => set手因(e.target.value)} />
        </div>
      )}
      {截图.框}
      {能改 && 少了 && <div role="status" className="pay-short-hint">{少了}</div>}
      {板块 && 稿.提示}
      {重号 && <div role="status" className="pay-short-hint" data-testid="pay-dup">{重号}</div>}
      {推到 && <div role="status" className="pay-short-hint">必填齐了，自动推到「{推到.join("」→「")}」</div>}
      {后果框}
    </Card>
  );
}

