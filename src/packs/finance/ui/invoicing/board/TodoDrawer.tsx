"use client";
/**
 * 财务待办右侧面板（T-1077）：从上到下三块（谁多少钱、原件、影响到哪），底下按钮固定。确认和退回都是 Todo.tsx 现有的动作，这里只摆和拦连点。
 * 换一条时按 key 重挂：原件和数没到齐前按钮点不了。
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { Button, Image, Segmented } from "antd";
import { LinkPending } from "@/components/NavProgress";
import SideDrawer from "@/components/kit/SideDrawer";
import { 币种名 } from "@/lib/currency";
import { 是图片 } from "@/lib/attachment-rules";
import { 补充 } from "@/packs/finance/lib/board/contract-delta";
import type { 面板类, 待办详情, 原件 } from "@/packs/finance/lib/board/todo-detail";
import type { 待办行, 到账行, 合同行 } from "@/packs/finance/lib/board/board-todo";
import TodoPrice from "@/packs/finance/ui/invoicing/board/TodoPrice";
import { 读待办详情Action } from "@/packs/finance/ui/invoicing/board/todo-detail-actions";
import TodoCancel, { type 办取消 } from "@/packs/finance/ui/invoicing/board/TodoCancel";
import TodoSettle from "@/packs/finance/ui/invoicing/board/TodoSettle";

const 类题: Record<面板类, string> = { 到账: "确认到账", 退款: "确认退款", 合同: "审合同", 取消: "确认取消", 退货: "确认退货", 结算: "办结算", 底价: "填参考底价" };
const 数 = (n: number | null) => (n == null ? "请核" : n.toLocaleString("zh-CN"));
const 数字 = (n: number | null, c: string | null) => (n == null || !c ? "请核" : `${数(n)} ${币种名(c)}`);
/** 大字金额：币种小一号。数和币种永远在一行 */
const 大数 = (n: number | null, c: string | null, 号 = "") => (n == null || !c ? `${号}请核` : <span className="ftd-dr-num">{号}{数(n)} <small>{币种名(c)}</small></span>);
/** 正文里的「数 币种」，同样不拆开 */
const 连着 = (n: number | null, c: string | null) => <span className="ftd-dr-num">{数字(n, c)}</span>;

export function 确认字(类: 面板类, x: 待办行, 种类?: string): string {
  const 加减 = 补充(种类, x.金额);
  if (加减) return `同意${加减} ${数字(Math.abs(x.金额!), x.币种)}`;
  if (类 === "合同") return x.金额 == null ? "同意作废合同" : `同意改成 ${数字(x.金额, x.币种)}`;
  return `确认${类} ${数字(x.金额, x.币种)}`;
}

/** 图片直接看；PDF 取回来按 PDF 摆（接口对 PDF 只给下载）；别的给下载。到了（含打不开）告诉外面 */
function FilePane({ a, 藏, 到了, 坏了 }: { a: 原件; 藏: boolean; 到了: () => void; 坏了: () => void }) {
  const 址 = `/api/attachments/${a.id}`;
  const 图 = 是图片(a.mime), pdf = a.mime === "application/pdf";
  const [本地, set本地] = useState<string | null>(null);
  const [坏, set坏] = useState(false);
  const 打不开 = () => { set坏(true); 坏了(); 到了(); };
  useEffect(() => {
    if (!图 && !pdf) 到了();
    if (!pdf) return;
    let 走了 = false, url = "";
    fetch(址).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error()))).then((字) => {
      if (走了) return;
      url = URL.createObjectURL(new Blob([字], { type: "application/pdf" }));
      set本地(url);
      到了();
    }).catch(() => { if (!走了) 打不开(); });
    return () => { 走了 = true; if (url) URL.revokeObjectURL(url); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <figure className="ftd-dr-file" hidden={藏}>
      {图 && !坏 && <Image src={址} alt={a.name} preview={{ cover: false }} onLoad={到了} onError={打不开} />}
      {本地 && <iframe src={`${本地}#toolbar=0&navpanes=0&view=Fit`} title={a.name} />}
      {坏 && <p className="ftd-err">原件打不开</p>}
      <figcaption>{a.name}{a.注 && <span className="ftd-dr-note">{a.注}</span>}</figcaption>
    </figure>
  );
}

/** 确认带上面板里这一刻的金额和币种 */
type 回调 = { 确认: (现行: 待办行) => Promise<unknown>; 退回?: () => void; 办取消: 办取消; 结算走: () => void; 底价走: () => void; 结算留: (话: string) => void; 附言格?: React.ReactNode };

function PanelBody({ 类, x, 忙, 错, 确认, 退回, 办取消, 结算走, 结算留, 底价走, 附言格 }: { 类: 面板类; x: 待办行; 忙: boolean; 错?: string } & 回调) {
  const [重读, set重读] = useState(0);
  const [详, set详] = useState<待办详情 | null>(null);
  const [到了的, set到了的] = useState<string[]>([]);
  const [在办, set在办] = useState(false);
  const [打不开, set打不开] = useState(false);
  const [看第, set看第] = useState(0);
  useEffect(() => {
    let 走了 = false;
    读待办详情Action(类, x.id)
      .then((r) => { if (!走了) set详((r as 待办详情 | null) ?? { ok: false, error: "财务板块已经关了，刷新看看" }); })
      .catch(() => { if (!走了) set详({ ok: false, error: "没读出来，关掉再点开" }); });
    return () => { 走了 = true; };
    // 取消办失败要重读：别人先办掉了，面板得说出来
  }, [类, x.id, 类 === "取消" && 错, 重读]);
  const 件 = 详?.ok ? 详.原件 : [];
  const 齐 = !!详?.ok && 件.every((a) => 到了的.includes(a.id));
  const 自己提 = 类 === "合同" && (x as 合同行).自己提;
  const 只能拒 = 类 === "合同" ? (x as 合同行).只能拒 : undefined;
  const 现 = 详?.ok ? 详.现 : undefined;
  const 现行 = 现 ? { ...x, 金额: 现.金额, 币种: 现.币种, ...(现.看到的 && { 看到的: 现.看到的 }) } : x;
  const 改过 = 类 !== "取消" && 类 !== "结算" && 类 !== "底价" && (现行.金额 !== x.金额 || 现行.币种 !== x.币种);
  const 办 = async () => {
    set在办(true);
    try { await 确认(现行); } finally { set在办(false); }
  };
  const 项 = (名: string, 值: React.ReactNode, 整行?: boolean) => <div className={整行 ? "ftd-dr-kv ftd-dr-wide" : "ftd-dr-kv"}><dt>{名}</dt><dd>{值}</dd></div>;
  const 种类 = 详?.ok ? 详.种类 : undefined;
  const 加减 = 补充(种类, 现行.金额);
  const 合计字 = (们: { 币种: string; 数: number }[]) => (们.length ? 们.map((s) => <span key={s.币种} className="ftd-dr-num">{数字(s.数, s.币种)}</span>) : "请核");
  const 当前 = 件[看第] ?? 件[0];
  const 申请 = 类 === "合同" ? (现行 as 合同行) : undefined;
  const 款 = 类 === "到账" ? (x as 到账行) : undefined;
  const 签回不同 = 申请?.申请金额 != null && (申请.金额 !== 申请.申请金额 || 申请.币种 !== 申请.申请币种);
  const 段们 = !详?.ok || 类 === "合同" ? [] : 详.段.length ? 详.段 : [{ 段: "没对到付款阶段", 币种: x.币种 ?? "", 应收: null, 已收: null, 还差: null, 本笔: undefined }];
  // 读法只在跨段或有多出时带本笔：没带的就是整笔记这一段；有多出又没带 = 各段早收齐了
  const 记入 = (s: (typeof 段们)[number]) => s.本笔 ?? (s.应收 == null ? null : 详?.ok && 详.多出 != null ? 0 : 现行.金额);
  const 收齐前 = 段们[0]?.段 === "各段都收齐了";
  const 改了 = [现行.金额 !== x.原金额 && "合同金额", 现行.币种 !== x.原币种 && "币种"].filter(Boolean).join("、") || "金额没变";
  const 退款原件信息 = 详?.ok && (
    <>
      {项("付款方", 详.付款方 || "没填")}
      {项("到账日", 详.到账日 ?? "—")}
      {项("流水号", !详.流水号 ? "没填" : <>{详.流水号}<span className={详.重号 ? "ftd-err" : "ftd-dr-none"}>{详.重号 ?? "没发现重号"}</span></>)}
    </>
  );
  const 表 = 详?.ok && (
    <>
      <table className="ftd-dr-table">
        <thead><tr><th>付款阶段</th><th>应收</th><th>已收</th><th>{类 === "到账" ? "这笔记入" : "还差"}</th></tr></thead>
        <tbody>
          {段们.map((s, i) => (
            <tr key={i}>
              <td>{s.段}{s.币种 && s.币种 !== 现行.币种 ? `（${币种名(s.币种)}）` : ""}</td>
              <td>{数(s.应收)}</td><td>{数(s.已收)}{s.手续费 ? <div className="ftd-dr-fee">银行手续费 {数(s.手续费)}</div> : null}</td><td className="ftd-dr-key">{数(类 === "到账" ? 记入(s) : s.还差)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {详.多出 != null && (
        <p className="ftd-dr-over">多收 {连着(详.多出, 现行.币种)}，{收齐前 ? "各段早已收齐" : `${段们.length === 1 ? "这一段" : 段们.length === 2 ? "两段" : `${段们.length} 段`}都收齐后还多出来的`}</p>
      )}
    </>
  );
  return (
    <div className="ftd-dr">
      <div className="ftd-dr-body">
        <section className="ftd-dr-nums wmod" aria-label="核对的数">
          <p className="ftd-dr-who">{类 === "结算" ? x.项目 : <>{x.客户 ?? "—"} · {x.项目}</>}</p>
          {!详 && <p className="ftd-dr-none">读取中</p>}
          {详 && !详.ok && <p role="alert" className="ftd-err">{详.error}</p>}
          {详?.ok && (
            <>
              {类 !== "结算" && 类 !== "底价" && <p className="ftd-dr-amt">
                {加减 ? 大数(Math.abs(现行.金额!), 现行.币种, 加减 === "加" ? "＋" : "－") : 类 === "合同" ? <>{大数(x.原金额 ?? null, x.原币种 ?? null)} →{"\u00a0"}{现行.金额 == null ? "作废" : 大数(现行.金额, 现行.币种)}</> : 大数(现行.金额, 现行.币种)}
              </p>}
              {款?.汇率待补 && (
                <p className="pay-fx-todo" data-testid="ftd-dr-fx">汇率待补{款.补汇率链 && <>　<Link href={款.补汇率链}>去补汇率<LinkPending /></Link></>}</p>
              )}
              {签回不同 && <p className="ftd-err">签回金额不同，申请的是 {数字(加减 ? Math.abs(申请!.申请金额!) : 申请!.申请金额!, 申请!.申请币种 ?? null)}</p>}
              {加减 && <p className="ftd-dr-who">补充协议，另{加减}一份</p>}
              <dl>
                {类 === "到账" && 退款原件信息}
                {项(类 === "取消" || 类 === "底价" ? "负责人" : "提交人", x.提人 ?? "—")}
                {类 === "底价" && 项("报价金额", 现行.金额 ? 数字(现行.金额, 现行.币种) : "没填")}
                {类 === "取消" && 项("已收", 详.已收?.length ? 合计字(详.已收) : x.平台单 ? "平台单的到账看结算批次" : "没有回款")}
              </dl>
              {类 === "底价" && 详.底价 && <TodoPrice projectId={x.id} 底价={详.底价} 办完={底价走} />}
              {类 === "结算" && 详.结算 && (
                <TodoSettle projectId={x.id} 结算={详.结算} 发票只读={详.发票只读} 办完={(果) => {
                  if (果.确认了) { 结算走(); return; }
                  if (果.没办成) 结算留(果.没办成);
                  set重读((n) => n + 1);
                }} />
              )}
            </>
          )}
        </section>
        {详?.ok && 类 !== "取消" && 类 !== "结算" && 类 !== "退货" && 类 !== "底价" && (
          <section className="ftd-dr-files wmod" aria-label="原件">
            <div className="ftd-dr-head">
              <h3>{详.原件叫}</h3>
              {当前 && <a href={`/api/attachments/${当前.id}?download`} aria-label={`下载 ${当前.name}`}>下载</a>}
            </div>
            {!件.length && <p className="ftd-dr-none">没传原件</p>}
            {件.length > 1 && <Segmented block value={件.indexOf(当前)} options={件.map((a, i) => ({ label: a.name, value: i }))} onChange={set看第} />}
            {/* 几份都挂着只藏起来：每一份都要取到（或报打不开）确认钮才亮 */}
            {件.map((a) => <FilePane key={a.id} a={a} 藏={a !== 当前} 坏了={() => set打不开(true)} 到了={() => set到了的((s) => (s.includes(a.id) ? s : [...s, a.id]))} />)}
          </section>
        )}
        {详?.ok && 类 === "取消" && x.能办 && (
          <TodoCancel projectId={x.id} 平台单={x.平台单} 币={详.现.币种 ?? "CNY"} 忙={忙} 办={办取消} />
        )}
        {详?.ok && 类 !== "取消" && 类 !== "结算" && 类 !== "退货" && 类 !== "底价" && (
          <section className="ftd-dr-to wmod" aria-label="影响到哪">
            <div className="ftd-dr-head"><h3>{类 === "到账" ? "这笔钱记到哪" : 类 === "退款" ? "退哪笔" : 加减 ? "合同合计" : "改了哪几项"}</h3></div>
            {加减 && 详.合计 ? (
              <dl className="ftd-dr-sum">{项("原合同合计", 合计字(详.合计.原), true)}{项(加减 === "加" ? "加上后合计" : "减去后合计", 合计字(详.合计.后), true)}{项("变更原因", 详.原因 || x.附注 || "没填", true)}</dl>
            ) : 类 === "合同" ? (
              <dl>{项("改了", 改了, true)}{项("变更原因", 详.原因 || x.附注 || "没填", true)}</dl>
            ) : (
              <>
                {类 === "退款" && <dl>{退款原件信息}{详.退款账 && 项("退完还剩", 连着(详.退款账.还剩, 现行.币种))}{项("退款原因", 详.原因 || x.附注 || "没填", true)}</dl>}
                {表}
              </>
            )}
            {类 === "合同" && 详.提示?.map((h) => <p key={h} className="ftd-dr-over">{h}</p>)}
          </section>
        )}
      </div>
      <div className="ftd-dr-foot">
        {(自己提 || 只能拒 || 改过 || 打不开 || (错 && 类 !== "结算")) && (
          <div className="ftd-dr-say">
            {自己提 && <span className="ftd-dr-none">您发起的，要另一位审</span>}
            {只能拒 && !自己提 && <span className="ftd-dr-none">{只能拒}</span>}
            {改过 && <span role="status" className="ftd-err">金额刚改过</span>}
            {打不开 && <span className="ftd-err">原件打不开</span>}
            {错 && 类 !== "结算" && <span role="alert" className="ftd-err">{错}</span>}
          </div>
        )}
        {x.能办 && !自己提 && 类 !== "取消" && 类 !== "结算" && 类 !== "底价" && (
          <>
            {退回 && <Button disabled={忙 || 在办} onClick={退回}>{类 === "合同" ? "不同意" : "退回"}</Button>}
            {!只能拒 && 附言格}
            {/* detail > 1 = 连点的第二下：上一条刚办完、按钮还在鼠标下，不算数 */}
            {!只能拒 && <Button type="primary" loading={忙 || 在办} disabled={忙 || 在办 || !齐} onClick={(e) => { if (e.detail <= 1) void 办(); }}>{类 === "合同" && !详?.ok ? "同意合同变更" : 确认字(类, 现行, 种类)}</Button>}
          </>
        )}
      </div>
    </div>
  );
}

export default function TodoDrawer({ 类, x, 剩, 忙, 错, 确认, 退回, 办取消, 结算走, 结算留, 底价走, 附言格, on关 }: { 类: 面板类; x: 待办行 | 到账行 | 合同行; 剩: number; 忙: boolean; 错?: string; on关: () => void } & 回调) {
  return (
    <SideDrawer open 宽={560} rootClassName="ftd-drawer" title={类题[类]} extra={剩 ? <span className="ftd-dr-left">还剩 {剩} 条</span> : null} zIndex={999} onClose={on关} destroyOnHidden>
      {/* 列表里这条的金额变了也重读 */}
      <PanelBody key={类 === "结算" ? `结算:${x.id}` : `${类}:${x.id}:${x.金额}:${x.币种}`} 类={类} x={x} 忙={忙} 错={错} 确认={确认} 退回={退回} 办取消={办取消} 结算走={结算走} 底价走={底价走} 附言格={附言格} 结算留={结算留} />
    </SideDrawer>
  );
}
