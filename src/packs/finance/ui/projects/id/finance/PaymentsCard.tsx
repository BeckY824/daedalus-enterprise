"use client";

import type { 原因门槛 } from "@/lib/biz-core/reason-text";
import { useState } from "react";
import { useCardName } from "@/components/project/card-names";
import { 计数题 } from "@/components/project/ProjectFold";
import { useRouter } from "next/navigation";
import { Button, Card, Input, InputNumber, Select, Space } from "antd";
import { useFormDraft } from "@/components/FormDraft";
import { WhyOff } from "@/components/SchemeC";
import { 金额重填话 } from "@/lib/disabled-why";
import AmountInput, { 金额认不出 } from "@/components/AmountInput";
import DatePicker from "@/components/BusinessDatePicker";
import SaveButton from "@/components/SaveButton";
import CountUp from "@/components/CountUp";
import { useConsequence } from "@/components/ConsequenceDialog";
import { 币种选项, 金额, 合计文字, 按币种合计, 默认币种, 是币种 } from "@/lib/currency";
import { dayjs } from "@/lib/utils";
import { 减退款, 待确认字, type 已退款 } from "@/packs/finance/lib/payment-pct"; import { 钱字 } from "@/components/project/money-cell";
import type { 回款 } from "@/packs/finance/lib/payment-db";
import { 还应收, 回款少于应收, type 应收依据 } from "@/packs/finance/lib/payment-hint";
import { 记回款, 删回款 } from "@/packs/finance/ui/projects/payment-actions";
import type { 归份卡数据 } from "@/packs/finance/lib/board/pay-part-db";
import type { 归哪份 } from "@/packs/finance/lib/board/money";
import { PayPartPick, PayPartTag } from "@/packs/finance/ui/projects/id/finance/PayPart";
import { 问同款回款再记, 没记话 } from "@/components/pay-dup-confirm";
import { useReceiptShot } from "@/packs/finance/ui/projects/id/finance/ReceiptShot";
import { PayFxLine, PayFxSum } from "@/packs/finance/ui/projects/id/PaymentFx"; import { 原因上限 } from "@/packs/finance/lib/payment-fx"; import { useLinkFocus, 指着 } from "@/lib/link-focus"; import { PayCheckState } from "@/packs/finance/ui/projects/id/PayCheckState"; import { 到账落点, 待我确认的回款 } from "@/packs/finance/ui/projects/id/finance/pay-wait";
import { PayProof, PayRevokeOnly } from "@/packs/finance/ui/projects/id/PayProof"; import { BankFee } from "@/packs/finance/ui/projects/id/BankFee";
import { 回款凭证按钮, type 回款凭证数据 } from "@/lib/biz-core/proof-card";

const 满宽样: React.CSSProperties = { width: "100%" };
const 流水样: React.CSSProperties = { width: 160 };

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
    // 框不灰：存的那会儿又改了的格留着，只清交上去后没再动的；起始值记成交上去的那份（T-1897）
    稿.存好接着填({ 框: { 数, 流水, 付款方, 币, 日, 手选 } });
    set流水((v) => (v === 流水 ? "" : v));
    set付款方((v) => (v === 付款方 ? "" : v));
    set数((v) => (v === 数 ? null : v));
    set手选((v) => (v === 手选 ? null : v));
    if (r.id) await 截图.传(r.id, 数);
    set重号("提醒" in r && r.提醒 ? r.提醒 : null);
    set推到("自动推到" in r && r.自动推到?.length ? r.自动推到 : null);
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

