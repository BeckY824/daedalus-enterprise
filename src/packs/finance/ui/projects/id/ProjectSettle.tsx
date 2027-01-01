"use client";

/**
 * 项目详情「合同与财务」订单阶段的结算块（金额第一刀·界面，1212A-67D）：结算金额、结算币种、结算底价、状态、确认人和时间、已开票金额、开票%。
 * 数据由服务端 结算格of 按身份算好：关着「财务管理」不传（整块不摆）；底价 = null 的角色不摆底价一行。
 * 能填的人（财务名单、系统管理员）有「填结算」和「确认」；撤销确认只有系统管理员，原因必填，并写明提成一起退回。其他人只读。
 * 写都走 ../settle-actions（server action → packs/finance/lib/settle-write.ts，身份、开关、校验、留痕、提成固定 / 退回都在那边判）；
 * 出错的话用服务端回的原句（settle-words.ts），这里不另写。确认 / 填 / 撤销都防重复点（点一下就锁，回来才放）；返回「变了: false」不弹成功。
 */
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { 连着才刷新, 断着网 } from "@/lib/refresh-online";
import { App, Button, Input, InputNumber, Modal, Select, Tag } from "antd";
import AmountInput, { 金额认不出 } from "@/components/AmountInput";
import { 币种选项, 金额 } from "@/lib/currency";
import { 空值符 } from "@/lib/empty-value";
import { fmtDateTime } from "@/lib/utils";
import { 底价名, 撤销确认后果话, 早固定撤销话, 默认结算币种 } from "@/lib/project-core/settle-names";
import { 有效底价 } from "@/packs/finance/lib/commission";
import { 开票比字, 开票超可开票, 开票超可开票话, 填结算前端问题, 算式没看懂话, 底价预填, 底价重填话, 能补底价, 底价可写, 请本人重填话, 结算预填话, type 结算格 } from "@/packs/finance/lib/settle-view";
import { 算算式 } from "@/lib/money-formula";
import { 已确认过话, 已确认不能填话, 原因上限 } from "@/lib/project-core/settle-words";
import { 已开票只读格 } from "@/packs/finance/ui/projects/id/ProjectInvoiceCard";
import { 发票卡落点 } from "@/lib/biz-core/proof-card";
import { 定位到模块 } from "@/app/(app)/projects/[id]/ProjectFillRequired";
import { 折人民币后缀 } from "@/packs/finance/ui/projects/id/OrderFx";
import { 填项目结算, 确认项目结算, 撤销项目结算确认, 改项目已开票金额 } from "@/app/(app)/projects/actions";
import { 存项目底价 } from "@/packs/finance/ui/projects/commission-actions";
import { useConsequence } from "@/components/ConsequenceDialog";

const 满宽: React.CSSProperties = { width: "100%" };
const 空 = <span className="proj-one proj-settle-empty" data-empty="">{空值符}</span>;
/** 一行放不下「…」，悬停（data-tip）看全文 */
const 一行 = (字: string) => <span className="proj-one" data-tip={字}>{字}</span>;
const 钱格 = (n: number | null, 币: string | null) => (n == null ? 空 : 一行(金额(n, 币 ?? undefined)));
/** 敲的算式连同算出来的数一对存（审后修 1）：之后框里的数被步进 / 别的办法改成别的，对不上就当算式不作数 */
type 算式对 = { 式: string; 值: number | null };
const 记算式 = (set: (v: 算式对 | null) => void) => (式: string | null) => {
  if (!式) { set(null); return; }
  const r = 算算式(式);
  set({ 式, 值: r.类 === "值" ? r.值 : null });
};
/** 原式只在「算出来的数 = 框里现在的数」时作数；用来显示，也用来决定提交带不带 */
const 有效算式 = (对: 算式对 | null, 数: number | null | undefined): string | null =>
  对 && typeof 数 === "number" && !Number.isNaN(数) && 对.值 === 数 ? 对.式 : null;

/** 框下一行小字：敲的是算式时写原式（框里已是算出来的数）；数不是数（认不出）、没有原式、框里的数已被改成别的都不摆；含 % 时同一行补一句口径 */
const 算式行 = (对: 算式对 | null, 数: number | null | undefined, id: string) => {
  const 原式 = 有效算式(对, 数);
  return 原式 ? <span className="muted proj-settle-formula" data-testid={id}>算式：{原式}{原式.includes("%") ? "（百分号按除以 100 算）" : ""}</span> : null;
};

export default function ProjectSettle({ projectId, 结算, 打开请求, 发票只读, 中间行, 办完, 无跳转 }: { /** 财务待办面板里办：存完 / 确认完告诉外面；面板里没有发票卡可跳 */ 办完?: (果: { 确认了?: true; 没办成?: string }) => void; 无跳转?: boolean; projectId: string; 结算: 结算格; 打开请求?: number; 发票只读?: boolean; /** 项目金额总览卡把定金 / 合同金额 / 居间费 / 可开票夹在结算状态和已开票金额之间；不传 = 原样 */ 中间行?: React.ReactNode }) {
  const router = useRouter();
  const { message } = App.useApp();
  // 防重复点：ref 立刻锁（state 要等下一轮渲染），state 只管按钮转圈
  const 锁 = useRef(false);
  const [忙, set忙] = useState<"" | "填" | "确认" | "撤销" | "补底价" | "改开票">("");
  const 跑 = async (名: "填" | "确认" | "撤销" | "补底价" | "改开票", 做: () => Promise<void>) => {
    if (锁.current) return;
    锁.current = true; set忙(名);
    try { await 做(); } catch (e) { message.error(断着网(e) ? "没连上服务器，填的还在，连上网后再点一次" : "没成功，请稍后再试"); 连着才刷新(router, e); } finally { 锁.current = false; set忙(""); }
  };

  // 填结算框：每一格 undefined = 本人没动过，显示和提交都跟着页面最新的值（刷新后别人改的会带过来）；动过才用本人填的
  const [填开, set填开] = useState(false);
  const [金额值, set金额值] = useState<number | null | undefined>(undefined);
  const [币值, set币值] = useState<string | undefined>(undefined);
  const [开票值, set开票值] = useState<number | null | undefined>(undefined);
  const [底价值, set底价值] = useState<number | null | undefined>(undefined);
  const [填错, set填错] = useState("");
  // 1218A T-0507：结算金额、底价敲的是算式时的原式（框里换成算出来的数，原式写在框下；不是算式 = null）
  const [金额算式, set金额算式] = useState<算式对 | null>(null);
  const [底价算式, set底价算式] = useState<算式对 | null>(null);
  // 外币结算自动没取到汇率时，同一张表里手填汇率 + 原因，一次提交
  const [汇率值, set汇率值] = useState<number | null>(null);
  const [汇率说, set汇率说] = useState("");
  // 服务端拒时带「要手录汇率」标记就显示汇率 + 原因两格，显示后留到关弹窗或换币种
  const [要手录, set要手录] = useState(false);
  // 平台单默认值（T-1162）：本人没动过金额才带；换了币种不带（数是按订单币种的）
  const 预填 = 结算.金额 == null ? 结算.预填 : undefined;
  const 币 = 币值 ?? 预填?.币种 ?? 结算.币种 ?? 默认结算币种;
  const 用预填 = 预填 && 金额值 === undefined && 币 === 预填.币种;
  const 金额有 = 金额值 !== undefined ? 金额值 : 用预填 ? 预填.金额 : 结算.金额;
  const 开票有 = 开票值 === undefined ? 结算.已开票金额 : 开票值;
  // 负责人本人填过的底价（或提成已固定）：这一格只读，照原值、原币种显示
  const 底价能写 = 底价可写(结算.底价);
  const 本人填的 = 结算.底价?.财务能写 === false && !结算.底价.已固定;
  const 底价框币 = 本人填的 ? 结算.底价?.币种 ?? 币 : 币;
  const 底价有 = 本人填的 ? 结算.底价!.值 : 底价值 === undefined ? 底价预填(结算.底价, 币) : 底价值;
  const 重填话 = 底价能写 && 底价值 === undefined ? 底价重填话(结算.底价, 币) : null;
  const 开填 = () => { set金额算式(null); set底价算式(null); set金额值(undefined); set币值(undefined); set开票值(undefined); set底价值(undefined); set填错(""); set汇率值(null); set汇率说(""); set要手录(false); set填开(true); };
  // 出错（被别人确认 / 撤销 / 补过底价、离开订单阶段、断网）：刷新一次拿最新数，框里已填的留着
  const 出错 = (话: string, 放: (s: string) => void) => { 放(话); router.refresh(); };
  const 存 = () => void 跑("填", async () => {
    const 问 = 填结算前端问题({ 金额: 金额认不出(金额有) ? null : 金额有, 币种: 币, 认不出: 金额认不出(金额有) });
    if (问) { set填错(问); return; }
    if (金额认不出(底价有)) { set填错(算式没看懂话); return; }
    if (金额认不出(开票有)) { set填错("已开票金额要填数字"); return; }
    // 只交本人改过的格：没动的不传（不传 = 服务端不动）；本人清空才传 null
    // 看到的 = 页面此刻显示的五样（出错刷新后跟着最新的）：库里和它不一样 = 别人刚改过，服务端拒，框里已填的留着
    const 带金额算式 = 金额值 !== undefined ? 有效算式(金额算式, 金额有) : null;
    const 带底价算式 = 底价能写 && 底价值 !== undefined ? 有效算式(底价算式, 底价有) : null;
    const r = await 填项目结算(projectId, {
      看到的: { 结算金额: 结算.金额, 币种: 结算.币种, 底价: 结算.底价?.值 ?? null, 底价币种: 结算.底价?.币种 ?? null, 已开票金额: 结算.已开票金额 },
      结算金额: 金额有 as number, 币种: 币,
      ...(开票值 !== undefined ? { 已开票金额: 开票值 } : {}),
      ...(底价能写 && 底价值 !== undefined ? { 底价: 底价值 } : {}),
      // 数是按算式算的：把原式一起交，服务端再算一遍、对上才存，原式进操作日志
      ...(带金额算式 || 带底价算式
        ? { 算式: { ...(带金额算式 ? { 结算金额: 带金额算式 } : {}), ...(带底价算式 ? { 底价: 带底价算式 } : {}) } }
        : {}),
      ...(汇率值 != null ? { 汇率: { rate: 汇率值, reason: 汇率说 } } : {}),
    });
    if (!r.ok) { if ("需手录汇率" in r && r.需手录汇率) set要手录(true); 办完?.(r.error === 已确认不能填话 ? { 没办成: r.error } : {}); 出错(r.error, set填错); return; }
    set填开(false);
    if (r.变了) message.success("已保存，等确认"); else message.info("和现在一样，没有变化");
    if ("汇率话" in r && r.汇率话) message.info(r.汇率话);
    办完?.({});
    router.refresh();
  });

  const 确认 = () => void 跑("确认", async () => {
    // 带上页面此刻看到的结算金额、币种、底价，和弹框那句的核对码；对不上（别人刚改过 / 页面是旧的）：显示服务端原句，并刷新数据，让人看到新数再确认（不自动重试）
    const r = await 确认项目结算(projectId, { 结算金额: 结算.金额 ?? Number.NaN, 币种: 结算.币种 ?? "", 底价: 结算.底价?.值 ?? null, 底价币种: 结算.底价?.币种 ?? null, ...(结算.确认后提成?.核对码 ? { 核对码: 结算.确认后提成.核对码 } : {}) });
    if (!r.ok) { message.error(r.error); 办完?.({ 没办成: r.error }); router.refresh(); return; }
    // 变了 为假 = 别人刚确认过：照实说，不弹成功
    if (!r.变了) message.info(已确认过话);
    else message.success(r.固定了提成 ? "已确认，提成已按它固定" : r.没固定原因 ? `已确认（${r.没固定原因}）` : "已确认");
    办完?.(r.变了 ? { 确认了: true } : { 没办成: 已确认过话 });
    router.refresh();
  });

  // 补底价（确认后：底价没填、或底价币种和结算币种不同；财务和系统管理员走原「存项目底价」，不走填结算；提成已固定的不给改）
  const [补开, set补开] = useState(false);
  const [补值, set补值] = useState<number | null>(null);
  const [补错, set补错] = useState("");
  const [补算式, set补算式] = useState<算式对 | null>(null);
  const 补币 = 结算.币种 ?? 默认结算币种;
  const 补重填话 = 底价重填话(结算.底价, 补币);
  const 补 = () => void 跑("补底价", async () => {
    if (金额认不出(补值)) { set补错(算式没看懂话); return; }
    if (补值 == null || 补值 <= 0) { set补错(`请填大于 0 的${底价名(true)}`); return; }
    const r = await 存项目底价(projectId, 补值, { 结算币种: 结算.币种, 底价: 结算.底价?.值 ?? null, 底价币种: 结算.底价?.币种 ?? null }, 有效算式(补算式, 补值));
    if (!r.ok) { 出错(r.error, set补错); return; }
    set补开(false);
    // 按实际说：固定了才说「提成已固定」
    if (r.变了) message.success(r.固定了 ? `已补上${底价名(true)}，提成已按它固定` : `已补上${底价名(true)}`); else message.info("和现在一样，没有变化");
    router.refresh();
  });
  const 开补 = () => { set补算式(null); set补值(null); set补错(""); set补开(true); };

  // 改已开票金额（确认后；财务和系统管理员）：只动这一格，不动确认状态和提成；留痕在服务端
  const [票开, set票开] = useState(false);
  const [票值, set票值] = useState<number | null>(null);
  const [票错, set票错] = useState("");
  const [票因, set票因] = useState("");
  const 开票 = () => { set票值(结算.已开票金额); set票因(""); set票错(""); set票开(true); };
  const 存票 = () => void 跑("改开票", async () => {
    if (金额认不出(票值)) { set票错("已开票金额要填数字"); return; }
    if (票值 != null && 票值 <= 0) { set票错("已开票金额要大于 0；没有开票请清空"); return; }
    if (!票因.trim()) { set票错("改已开票金额要写原因"); return; }
    // 看到的 = 页面此刻显示的已开票金额、结算金额：库里和它不一样 = 别人刚改过，服务端拒并刷新，框里已填的留着
    const r = await 改项目已开票金额(projectId, 票值, { 已开票金额: 结算.已开票金额, 结算金额: 结算.金额 }, 票因);
    if (!r.ok) { 出错(r.error, set票错); return; }
    set票开(false);
    if (r.变了) message.success("已改已开票金额"); else message.info("和现在一样，没有变化");
    router.refresh();
  });

  // 撤销确认框（只有系统管理员；原因必填）
  const [撤开, set撤开] = useState(false);
  const [原因, set原因] = useState("");
  const [撤错, set撤错] = useState("");
  // 打开撤销框时看过的确认时刻：刷新后库里的确认时刻变了（别人撤了又重新确认）要重新看过才能点
  const [撤看过, set撤看过] = useState<string | null>(null);
  const 需重看 = 撤开 && 撤看过 !== 结算.确认于;
  const 撤 = () => void 跑("撤销", async () => {
    if (!原因.trim()) { set撤错("撤销确认要写原因"); return; }
    // 带上页面看到的确认时刻：别人撤了又重新确认过 = 不是同一次，服务端拒并让刷新
    if (需重看) return;
    const r = await 撤销项目结算确认(projectId, 原因, 撤看过 ? Date.parse(撤看过) : 0 /* 历史迁移行库里确认时刻为空：页面传 0 才对得上（67C-接口.md 收尾补） */);
    if (!r.ok) { 出错(r.error, set撤错); return; }
    set撤开(false);
    if (r.变了) message.success(r.退回提成 ? "已撤销确认，这次固定的提成已退回" : "已撤销确认");
    else message.info("已经不是已确认了");
    if (r.付款阶段说明) message.warning(r.付款阶段说明, 8);
    router.refresh();
  });

  // 头部「没填底价」点进来：没确认（待确认、还没填过）→ 打开填结算，已确认 → 打开补底价（只对能填的人）
  const 上次请求 = useRef(打开请求 ?? 0);
  useEffect(() => {
    if (!打开请求 || 打开请求 === 上次请求.current) return;
    上次请求.current = 打开请求;
    if (!结算.能填) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 头部「没填底价」点一下才来一次请求，按请求号只开一次框
    if (结算.状态 === "已确认") { if (能补底价(结算)) 开补(); } else 开填(); // 待确认和还没填过结算（状态空）都先去填结算
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [打开请求]);

  const 行 = (键名: string, 值: React.ReactNode, id?: string) => (
    <div className="proj-info-row" data-testid={id}><span className="proj-info-k" data-tip={键名}>{键名}</span>{值}</div>
  );
  const 状态字 = 结算.状态 === "已确认" ? <Tag color="green" bordered={false}>已确认</Tag> : 结算.状态 === "待确认" ? <Tag color="orange" bordered={false}>待确认</Tag> : 空;
  const 确认字 = 结算.状态 === "已确认" ? [结算.确认人, 结算.确认于 ? fmtDateTime(结算.确认于) : null].filter(Boolean).join(" · ") : "";
  const 已确认 = 结算.状态 === "已确认";
  const 币种说 = 结算.币种 ?? "";
  const 确认话 = (
    <div data-testid="proj-settle-confirm-tip">
      <div>结算金额：{结算.金额 == null ? 空值符 : 金额(结算.金额, 结算.币种 ?? undefined)}（{结算.币种 ?? 空值符}）</div>
      <div>{底价名(true)}：{有效底价(结算.底价?.值) == null ? "没填" : 金额(结算.底价!.值!, 结算.底价!.币种 ?? undefined)}</div>
      {结算.确认后提成 && <div data-testid="proj-settle-confirm-commission">{结算.确认后提成.话}</div>}
      <div className="muted">确认后看板、数据页等各处金额按它算；之后财务不能直接改，要改请系统管理员撤销确认。</div>
    </div>
  );
  const [问后果, 后果框] = useConsequence();
  const 摆确认 = 结算.能填 && 结算.状态 === "待确认";

  return (
    <div id="proj-settle" data-testid="proj-settle">
      {后果框}
      {行("结算金额", <>{钱格(结算.金额, 结算.币种)}<折人民币后缀 们={结算.金额 != null ? [{ 币: 结算.币种 ?? 默认结算币种, 数: 结算.金额 }] : []} 汇率={结算.赢单汇率} testid="proj-settle-rmb" /></>, "proj-settle-amount")}
      {行("结算币种", 币种说 ? 一行(币种说) : 空)}
      {结算.底价 && 行(底价名(true), 钱格(结算.底价.值, 结算.底价.币种), "proj-settle-base")}
      {行("结算状态", <span className="proj-one" data-testid="proj-settle-state">{状态字}{确认字 && <span className="proj-settle-by" data-tip={确认字}>{确认字}</span>}</span>)}
      {中间行}
      {行("已开票金额", 发票只读 && !无跳转 && 结算.已开票金额 != null ? <已开票只读格 金额字={金额(结算.已开票金额, 结算.已开票币种 ?? undefined)} 跳={() => 定位到模块(发票卡落点)} /> : 钱格(结算.已开票金额, 结算.已开票币种), "proj-settle-invoiced")}
      {行("开票%", <span className="proj-one" data-testid="proj-settle-pct" data-tip={结算.开票比 == null && 结算.已开票金额 != null ? (结算.可开票金额 == null ? "可开票金额还没有（合同金额没填），不算开票%" : "可开票金额不大于 0，不算开票%") : undefined}>{结算.开票比 == null ? 空值符 : 开票比字(结算.开票比)}</span>)}
      {(结算.能填 || 结算.能撤销) && (
        <div className="proj-info-row proj-settle-acts" data-testid="proj-settle-actions">
          <span className="proj-info-k" />
          {结算.能填 && !已确认 && <Button size="small" disabled={!!忙} onClick={开填} data-testid="proj-settle-fill">{结算.金额 == null ? "填结算" : "改结算"}</Button>}
          {结算.能填 && 已确认 && !发票只读 && <Button size="small" disabled={!!忙} onClick={开票} data-testid="proj-settle-invoiced-edit">改已开票金额</Button>}
          {结算.能填 && 已确认 && 请本人重填话(结算.底价, 结算.币种) && <span className="muted" data-testid="proj-settle-base-owner">{请本人重填话(结算.底价, 结算.币种)}</span>}
          {能补底价(结算) && <Button size="small" disabled={!!忙} onClick={开补} data-testid="proj-settle-addbase">{`补${底价名(true)}`}</Button>}
          {结算.能撤销 && 已确认 && <Button size="small" danger disabled={!!忙} onClick={() => { set原因(""); set撤错(""); set撤看过(结算.确认于); set撤开(true); }} data-testid="proj-settle-revoke">撤销确认</Button>}
          {摆确认 && (
            <Button size="small" type="primary" loading={忙 === "确认"} disabled={!!忙 || !!结算.确认不了} data-testid="proj-settle-confirm" onClick={() => void 问后果({ 题: "确认这笔结算？", 后果: [{ 标: "金额", 话: 确认话 }], 是: "确认", 否: "再想想", 危: false, 做: () => { void 确认(); } })}>确认</Button>
          )}
          {摆确认 && 结算.确认不了 && <span className="muted" data-testid="proj-settle-confirm-blocked">{结算.确认不了}</span>}
        </div>
      )}
      <Modal rootClassName="proj-settle-modal" open={填开} title={结算.金额 == null ? "填结算" : "改结算"} okText="保存" cancelText="取消" width={420} confirmLoading={忙 === "填"} onOk={存} onCancel={() => { if (!锁.current) set填开(false); }} destroyOnHidden>
        <div className="proj-settle-form">
          <label>结算金额<AmountInput aria-label="结算金额" min={0} max={1e12} precision={2} currency={币} value={金额有} onChange={(v) => set金额值(v)} 允许算式 on算式={记算式(set金额算式)} />{算式行(金额算式, 金额有, "proj-settle-formula-amount")}
            {预填 && 金额值 === undefined && <span className="muted" data-testid="proj-settle-prefill">{用预填 ? 结算预填话(预填) : `订单金额是按 ${预填.币种} 记的，换了币种请自己填`}</span>}</label>
          <label>结算币种<Select aria-label="结算币种" showSearch optionFilterProp="label" value={币} options={币种选项()} onChange={(v: string) => { set币值(v); set汇率值(null); set汇率说(""); set要手录(false); }} style={满宽} /></label>
          {发票只读 ? <p className="muted" data-testid="proj-settle-invoiced-ro">已开票金额取自发票合计，要改请到发票卡</p> : <label>已开票金额（{结算.已开票币种}，没有可不填）<AmountInput aria-label="已开票金额" min={0} max={1e12} precision={2} currency={结算.已开票币种} value={开票有} onChange={(v) => set开票值(v)} /></label>}
          {结算.底价 && (
            <label>{底价名(true)}（{底价框币}）
              <AmountInput aria-label={底价名(true)} min={0} max={1e12} precision={2} currency={底价框币} disabled={!底价能写} value={底价有} onChange={(v) => set底价值(v)} 允许算式 on算式={记算式(set底价算式)} />
              {算式行(底价算式, 底价有, "proj-settle-formula-base")}
              {重填话 && <span className="muted" data-testid="proj-settle-rebase-tip">{重填话}</span>}
              {本人填的 && <span className="muted" data-testid="proj-settle-base-ro">{请本人重填话(结算.底价, 币) ?? "底价由负责人本人填，这里只能看"}</span>}
              {结算.底价.已固定 && <span className="muted">提成已固定，底价不能再改；要改请系统管理员走「更正实际提成」</span>}
            </label>
          )}
          {开票超可开票(开票有, 结算.可开票金额, 结算.已开票币种, 结算.可开票币种 ?? 结算.已开票币种) && <p className="muted" data-testid="proj-settle-over-tip">{开票超可开票话}</p>}
          {要手录 && (
            <div data-testid="proj-settle-fx-manual">
              <label>汇率（1 {币} 折多少元）<InputNumber aria-label="手动汇率" min={0.0001} max={1000} precision={6} controls={false} value={汇率值} onChange={(v) => set汇率值(typeof v === "number" ? v : null)} style={满宽} /></label>
              <label>手动录汇率的原因<Input aria-label="手动汇率原因" maxLength={200} value={汇率说} onChange={(e) => set汇率说(e.target.value)} /></label>
            </div>
          )}
          {填错 && <p role="alert" className="proj-settle-err">{填错}</p>}
        </div>
      </Modal>
      <Modal rootClassName="proj-settle-modal" open={补开} title={`补${底价名(true)}`} okText="保存" cancelText="取消" width={420} confirmLoading={忙 === "补底价"} onOk={补} onCancel={() => { if (!锁.current) set补开(false); }} destroyOnHidden>
        <div className="proj-settle-form">
          <label>{底价名(true)}（{补币}）<AmountInput aria-label={`补${底价名(true)}`} min={0} max={1e12} precision={2} currency={补币} value={补值} onChange={(v) => set补值(v)} 允许算式 on算式={记算式(set补算式)} />{算式行(补算式, 补值, "proj-settle-formula-addbase")}</label>
          {补重填话 && <p className="muted" data-testid="proj-settle-rebase-tip">{补重填话}</p>}
          <p className="muted">补上后，提成能固定的话当场固定。</p>
          {补错 && <p role="alert" className="proj-settle-err">{补错}</p>}
        </div>
      </Modal>
      <Modal rootClassName="proj-settle-modal" open={票开} title="改已开票金额" okText="保存" cancelText="取消" width={420} confirmLoading={忙 === "改开票"} onOk={存票} onCancel={() => { if (!锁.current) set票开(false); }} destroyOnHidden>
        <div className="proj-settle-form">
          <label>已开票金额（{结算.已开票币种}，没有可清空）<AmountInput aria-label="已开票金额" min={0} max={1e12} precision={2} currency={结算.已开票币种} value={票值} onChange={(v) => set票值(v)} /></label>
          <p className="muted">只改这一格，结算金额、确认状态和提成都不变；会记进操作记录。</p>
          <Input.TextArea aria-label="改已开票金额的原因" rows={3} maxLength={原因上限} placeholder="原因（必填，含清空），会记进操作记录" value={票因} onChange={(e) => set票因(e.target.value)} data-testid="proj-settle-invoiced-reason" />
          {开票超可开票(票值, 结算.可开票金额, 结算.已开票币种, 结算.可开票币种 ?? 结算.已开票币种) && <p className="muted" data-testid="proj-settle-over-tip">{开票超可开票话}</p>}
          {票错 && <p role="alert" className="proj-settle-err">{票错}</p>}
        </div>
      </Modal>
      <Modal rootClassName="proj-settle-modal" open={撤开} title="撤销结算确认" okText="撤销确认" okButtonProps={{ danger: true, disabled: 需重看 }} cancelText="取消" width={420} confirmLoading={忙 === "撤销"} onOk={撤} onCancel={() => { if (!锁.current) set撤开(false); }} destroyOnHidden>
        <div className="proj-settle-form">
          <p data-testid="proj-settle-revoke-who">这次确认：{确认字 || 空值符}</p>
          {需重看 && (
            <p role="alert" className="proj-settle-err" data-testid="proj-settle-revoke-changed">
              这笔结算的确认刚变过（已刷新），请看清上面新的确认再撤销。<Button size="small" type="link" onClick={() => set撤看过(结算.确认于)} data-testid="proj-settle-revoke-seen">我看过了</Button>
            </p>
          )}
          <p>撤销后结算回到「待确认」，各处金额回到按合同金额算。{结算.提成早固定 ? 早固定撤销话 : 撤销确认后果话}。</p>
          <Input.TextArea aria-label="撤销原因" rows={3} maxLength={原因上限} placeholder="原因（必填），会记进操作记录" value={原因} onChange={(e) => set原因(e.target.value)} />
          {撤错 && <p role="alert" className="proj-settle-err">{撤错}</p>}
        </div>
      </Modal>
    </div>
  );
}
