"use client";

/**
 * 项目详情「项目金额总览」卡（1217A-179，Even E-1133 / E-1135 §7；E-1601 起是「项目资料」下面单独一张卡，没填的收进「展开没填的」）：把原来散在资料区各处的金额行收到一处，固定顺序摆：
 * 提成总额 → 预计成交金额 → 结算金额 / 币种 / 结算底价 / 状态 → 定金 → 合同金额 → 居间费 → 可开票金额 → 已开票金额 · 开票% → 已开票 → 当前回款 · 回款%。
 * 只在「财务管理」开着（服务端给了 结算）且不是创建人只读 / 金额遮挡视图时摆；关着时这些行回到原来的位置、一个字不变（行函数两边共用）。
 * 每一格谁能看、谁能填、怎么存都沿用原来那一格的判断和动作（就地改框、ProjectSettle、ProjectInvoicedRow 原样复用），这里只管顺序。
 * 取数不加新查询：全是 load.ts 已经给到 项目详情 里的数。
 */
import { 生效份数 } from "@/lib/project/contract-card";
import ProjectSignDateRow from "@/components/project/ProjectSignDateRow";
import type { CSSProperties, ReactNode } from "react";
import { Button, Card } from "antd";
import { 金额, 合计文字, 按币种合计, 默认币种 } from "@/lib/currency";
import { 空值符 } from "@/lib/empty-value";
import { 预计金额名, 预计金额置灰原因 } from "@/lib/project-core/settle-names";
import { 可开票币种 } from "@/lib/project-core/invoice-amount";
import { 算式文字 } from "@/packs/finance/lib/fee-formula";
import { 开票比字 } from "@/packs/finance/lib/settle-view";
import { 回款比, 回款比没算话, 减退款, 待确认字 } from "@/packs/finance/lib/payment-pct";
import type { 钱格值 } from "@/lib/project-core/inline-edit";
import type { 已开票格 } from "@/lib/project-core/invoiced-words";
import type { 金额卡项目 } from "@/components/project/amount-facts";
import type { 结算格 } from "@/packs/finance/lib/settle-view";
import type { 提成卡 } from "@/packs/finance/lib/commission";
import type { 回款 } from "@/packs/finance/lib/payment-db";
import type { 已退款 } from "@/packs/finance/lib/payment-pct";
import type { 关着可开票格 } from "@/packs/finance/lib/invoice-closed";
import ProjectInlineField from "@/components/project/ProjectInlineField";
import ProjectInvoicedRow from "@/packs/finance/ui/projects/id/ProjectInvoicedRow";
import ProjectSettle from "@/packs/finance/ui/projects/id/ProjectSettle";
import 只显已填 from "@/components/project/OnlyFilled";
import { 币种不同提示, FeeRows } from "@/packs/finance/ui/projects/id/ProjectFeeRows";
import { 合同格 } from "@/components/project/contract-cell";
import OtherCurrency from "@/components/OtherCurrency";
import { 发票卡落点 } from "@/packs/finance/ui/projects/id/ProjectInvoiceCard";
import { 定位到模块 } from "@/components/project/locate-block";
import { useLinkFocus, 指着 } from "@/lib/link-focus";
import { 回款落点, 金额总览落点, 提成落点 } from "@/lib/biz-core/proof-card";
import { 折人民币后缀, OrderFxDetail } from "@/packs/finance/ui/projects/id/OrderFx";
import { 钱编辑器, 钱字, 费编辑器, type 钱格存法 } from "@/components/project/money-cell";

/** 订单阶段预计成交金额置灰（金额第一刀·界面）：灰字、不可点，原因在悬停 */
const 订单预计灰样: CSSProperties = { color: "var(--text-muted)" };

type 项目格 = 金额卡项目<结算格, 提成卡, 回款, 已退款, 关着可开票格>;

/** 详情页交进来的现成东西（行样式、字段权限、存法都是详情页原来那份，这里不另造） */
export type 金额格上下文 = {
  p: 项目格;
  资料行: () => { className: string; style?: CSSProperties };
  键: { className: string };
  字段能改: (名: string) => boolean;
  存钱格: ReturnType<typeof 钱格存法>;
  待填: (名: string) => ReactNode;
  占位确认: (名: string) => ReactNode;
  忙: boolean;
  问已开票: (格: 已开票格, 勾: boolean) => void;
  全见入口: boolean;
  折钱: boolean;
  钱展开: boolean;
  set钱展开: (v: boolean) => void;
  结算请求: number;
};

/** 摆不摆这张卡：「财务管理」开着（有 结算）且金额没被遮 */
export const 摆金额总览卡 = (p: 项目格): boolean => !!p.结算 && !p.钱不给;

/** 预计成交金额（关着叫「金额」）；订单阶段置灰只读 */
export function 预计成交行({ p, 资料行, 键, 字段能改, 存钱格, 待填, 占位确认 }: 金额格上下文) {
  if (p.钱不给) return null;
  return (
    <div data-amt="" {...资料行()}>
      {/* 「财务管理」开着：全站这一格叫「预计成交金额」；订单阶段置灰（以结算金额为准，服务端 改项目 也拦）。关着一个字不动 */}
      <span {...键} data-tip={p.结算 ? 预计金额名(true) : undefined}>{预计金额名(!!p.结算)}</span>
      <ProjectInlineField<钱格值> 项目号={p.id}
        名="金额"
        值={{ 数: p.amount || null, 币: p.currency }}
        能改={字段能改("商机金额") && !p.结算?.订单}
        回车存
        // 必填占位只对库里那个值说话：刚改过（乐观值）就直接显示新值
        显示={(v) => (p.结算?.订单 ? <span className="proj-one" style={订单预计灰样} data-tip={`${v.数 ? `${金额(v.数, v.币)}：` : ""}${预计金额置灰原因}`} data-testid="proj-amount-locked">{v.数 ? 金额(v.数, v.币) : 空值符}（以结算金额为准）</span> : v.数 === (p.amount || null) && p.必填?.还差.includes("金额") ? 占位确认("金额") : v.数 ? 钱字(金额(v.数, v.币)) : 待填("金额"))}
        存={(v) => 存钱格("金额", v)}
        编辑器={钱编辑器("金额")}
      />
    </div>
  );
}

/** 合同与财务那组：折叠行 / 定金 / 合同金额 / 居间费、其他费用 / 可开票金额（企业版 + 有 成交钱 才摆；折不折由详情页算好传进来） */
export function 钱组行(c: 金额格上下文) {
  const { p, 资料行, 键, 字段能改, 存钱格, 待填, 折钱, 钱展开, set钱展开 } = c;
  const 钱 = p.成交钱;
  if (!p.企业版 || !钱 || p.钱不给) return null;
  return (
    <>
      {/* 折不折：钱都空 + 本节点必填里没有这几项（配了的不折，只折空的非必填项） */}
      {折钱 && (
        <div data-half="" {...资料行()}>
          <span {...键}>合同与财务</span>
          <Button type="link" size="small" data-testid="proj-money-fold" aria-expanded={钱展开} onClick={() => set钱展开(!钱展开)}>{钱展开 ? "收起" : "展开"}</Button>
        </div>
      )}
      {(!折钱 || 钱展开) && (<>
        <div {...资料行()}>
          <span {...键}>定金金额</span>
          <ProjectInlineField<钱格值> 项目号={p.id}
            名="定金金额"
            值={{ 数: 钱.depositAmount, 币: 钱.depositCurrency ?? 默认币种 }}
            能改={字段能改("商机金额")}
            回车存
            显示={(v) => (v.数 !== null ? 钱字(金额(v.数, v.币)) : 待填("定金金额"))}
            存={(v) => 存钱格("定金金额", v)}
            编辑器={钱编辑器("定金金额")}
          />
        </div>
        <div {...资料行()} data-other={钱.别币 ? "" : undefined}>
          <span {...键}>合同金额</span>
          <ProjectInlineField<钱格值> 项目号={p.id}
            名="合同金额"
            值={{ 数: 钱.contractAmount, 币: 钱.contractCurrency ?? 默认币种 }}
            能改={字段能改("商机金额") && !p.合同卡?.合同们.length}
            回车存
            显示={(v) => (p.合同卡?.合同们.length ? 合同格(钱字(金额(v.数 ?? 0, v.币)), 生效份数(p.合同卡.合同们)) : v.数 !== null ? 钱字(金额(v.数, v.币)) : 待填("合同金额"))}
            存={(v) => 存钱格("合同金额", v)}
            编辑器={钱编辑器("合同金额")}
          />
          <折人民币后缀 们={p.合同卡?.合计.length ? p.合同卡.合计.map((x) => ({ 币: x.币种, 数: x.数 })) : 钱.contractAmount != null ? [{ 币: 钱.contractCurrency ?? p.currency ?? 默认币种, 数: 钱.contractAmount }] : []} 汇率={p.结算?.赢单汇率} testid="proj-contract-rmb" />
          <OtherCurrency 别币={钱.别币} />
        </div>
        {p.企业版 && <ProjectSignDateRow 项目id={p.id} 订单阶段={p.phase === "订单"} 能改={字段能改("商机金额")} 行属性={资料行()} 键={键} />}
        {([["居间费", "brokerFee"], ["其他费用", "otherFee"]] as const).filter(([名]) => (名 === "居间费" ? p.费用显?.居间费 : p.费用显?.其他费用) ?? true).map(([名, 列]) => (
          <div key={列} {...资料行()}>
            <span {...键}>{名}</span>
            <ProjectInlineField<钱格值> 项目号={p.id}
              名={名}
              值={{ 数: 钱[列] ?? null, 币: 钱.contractCurrency ?? 默认币种 }}
              能改={字段能改("商机金额")}
              回车存
              显示={(v) => (v.数 !== null ? 钱字(金额(v.数, v.币)) : 待填(名))}
              存={(v) => 存钱格(名, v)}
              编辑器={费编辑器(名, 钱.contractCurrency ?? 默认币种)}
            />
          </div>
        ))}
        <FeeRows c={c} />
        {/* 可开票金额（E-628 / 1217A-196）：数、算式、币种不同提示都是服务端 结算格of 按设置算好的（只读）；财务在开票列表可手改，手改过的以手改值为准并标「已手改」；算出负数照实显示 */}
        <div {...资料行()}>
          <span {...键}>可开票金额</span>
          {(() => {
            const 结 = p.结算;
            const 关 = 钱.关着可开票; // 「财务管理」关着没有 结算：服务端用同一个 可开票金额() 算好的数、币种、算式，这里只摆
            const 值 = 结 ? 结.可开票金额 ?? null : 关?.值 ?? null;
            const 手改 = p.可开票手改 != null;
            const 算式 = (结 ? 结.费用卡?.算式 : 关?.算式) ?? 算式文字(undefined, p.费用显);
            return 值 === null ? 待填("可开票金额") : <><span className={值 < 0 ? "proj-one inv-neg" : "proj-one"} data-tip={值 < 0 ? "费用超过合同金额，请核对" : 手改 ? "财务手改过，以手改值为准" : 算式}>{钱字(金额(值, 结?.可开票币种 ?? 关?.币种 ?? 可开票币种({ contractCurrency: 钱.contractCurrency, currency: p.currency })))}{手改 ? "（已手改）" : ""}</span>{币种不同提示(手改 ? 0 : 结?.费用卡?.币种不同)}</>;
          })()}
        </div>
      </>)}
    </>
  );
}

/** 结算块（金额第一刀·界面）：订单阶段才摆；「财务管理」关着不传 = 不摆。中间行 = 要夹在结算状态和已开票金额之间的行（总览卡里放合同与财务那组） */
function 结算块行({ p, 结算请求 }: 金额格上下文, 中间行?: ReactNode) {
  if (!p.企业版 || !p.成交钱 || p.钱不给 || !p.结算?.订单) return null;
  return <ProjectSettle projectId={p.id} 结算={p.结算} 打开请求={结算请求} 发票只读={p.凭证卡?.发票卡.有有效发票} 中间行={中间行} />;
}

/** 已开票一行（12-15 第三批；去勾选后只读，金额第二刀 D）：各阶段都摆，逻辑在 ProjectInvoicedRow.tsx */
export function 已开票行({ p, 资料行, 键, 忙, 问已开票, 全见入口 }: 金额格上下文) {
  if (!p.已开票 || p.钱不给) return null;
  return <ProjectInvoicedRow 格={p.已开票} 发票跳={p.凭证卡?.发票卡.有有效发票 ? () => 定位到模块(发票卡落点) : undefined} 忙={忙} 问={问已开票} 行属性={资料行()} 键={键} 全见入口={全见入口} />;
}

/** 当前回款；总览卡里后面跟回款%（分母 = 已确认的结算金额优先，没有用合同金额（口径同订单展示金额）；同币种才算，不同币种写「—」，超过 100% 照实写） */
export function 回款行(c: 金额格上下文, 带比 = false) {
  const { p, 资料行, 键, 待填 } = c;
  if (!p.企业版 || !p.成交钱 || p.钱不给 || !p.回款们) return null;
  const 们 = p.回款们;
  const 净 = 减退款(们, p.回款已退);
  const 待确认 = 待确认字(们);
  const 比 = 带比 && 们.length ? 回款比(净, {
    结算: p.结算 ?? null,
    合同: { 数: p.成交钱.contractAmount, 币: p.成交钱.contractCurrency ?? 默认币种 },
    合同合计币种数: p.合同卡?.合计.length,
  }) : null;
  return (
    <div {...资料行()}>
      <span {...键}>当前回款</span>
      {们.length ? 钱字(合计文字(按币种合计(净, (x) => x.amount, (x) => x.currency))) : <span className="proj-one">{待填("当前回款")}</span>}
      {待确认 && <span className="muted pay-pending" data-testid="proj-pay-pending">{钱字(`其中待确认 ${待确认}`)}</span>}
      {p.回款已退 && <span className="muted" data-testid="proj-pay-refunded">{钱字(`已退 ${合计文字(按币种合计(p.回款已退, (x) => x.amount, (x) => x.currency))}`)}</span>}
      {比 && (
        <span className="proj-pay-pct muted" data-testid="proj-pay-pct" data-tip={比.比 == null && 比.因 ? 回款比没算话[比.因] : "回款% = 当前回款 ÷ 已确认的结算金额（没有用合同金额）"}>{比.比 == null ? 空值符 : 开票比字(比.比)}</span>
      )}
      {带比 && 们.length > 0 && <Button type="link" size="small" className="pi-jump" data-testid="proj-pay-jump" aria-label="去回款卡" onClick={() => 定位到模块(回款落点)}>回款卡</Button>}
    </div>
  );
}

/** 提成总额：只读，取提成卡已算好的数（实际固定了用实际，否则预估）；能看提成的人才有 提成（T-0723 起含财务，E-1513）；没有提成卡 = 不摆；没算出来写「—」 */
function 提成总额行({ p, 资料行, 键 }: 金额格上下文) {
  const t = p.提成;
  if (!t) return null;
  const 数 = t.异常不计 || t.线下结清 || t.待判定 ? null : (t.实际 ?? t.预估)?.合计 ?? null;
  return (
    <div {...资料行()} data-testid="proj-amount-commission">
      <span {...键} data-tip="提成总额">提成总额</span>
      {数 == null ? <span className="proj-one" data-empty="提成总额">{空值符}</span> : 钱字(金额(数, t.币种))}
      {数 != null && <Button type="link" size="small" className="pi-jump" data-testid="proj-commission-jump" aria-label="去提成卡" onClick={() => 定位到模块(提成落点)}>提成卡</Button>}
    </div>
  );
}

/** 预计后 = 紧跟预计成交金额摆的一行（金额核实，详情页给；12-16 审后挪回预计成交金额下面） */
export default function ProjectAmountCard({ c, 预计后 }: { c: 金额格上下文; 预计后?: ReactNode }) {
  const 钱组 = 钱组行(c);
  const 结算 = 结算块行(c, 钱组);
  useLinkFocus(金额总览落点, c.p.id, (u) => 指着(u, 金额总览落点)); // 财务待办「结算」点「打开」
  return (
    <Card id={金额总览落点} className="proj-info proj-amount-card" title="项目金额总览" data-testid="proj-amount-card">
      <只显已填 钮测试id="proj-amount-more">
      {提成总额行(c)}
      {预计成交行(c)}
      {预计后}
      {结算 ?? 钱组}
      {c.p.结算?.赢单汇率 && <OrderFxDetail projectId={c.p.id} 汇率={c.p.结算.赢单汇率} />}
      {已开票行(c)}
      {回款行(c, true)}
      </只显已填>
    </Card>
  );
}
