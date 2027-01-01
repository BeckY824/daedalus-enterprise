"use client";

import { useTransition } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Pagination, Segmented, Tooltip } from "antd";
import EmptyState from "@/components/EmptyState";
import { LinkPending } from "@/components/NavProgress";
import FilterSelect from "@/components/FilterSelect";
import { 复盘列表每页 } from "@/packs/board/lib/review-tabs";
import { 周数们, 数的写法, type 有效沟通数 } from "@/packs/board/lib/eff-talk";
import type { 钻取数 } from "@/packs/board/lib/eff-talk-db";
import { fmtDateTime, smartTime } from "@/lib/utils";
import { TalkKindSwitch } from "@/packs/board/ui/overview/BoardTopics";
import { 千分 } from "@/packs/board/ui/overview/data-fmt";
import { usePendingParams } from "@/components/overview/pending-params";

/**
 * 复盘页「沟通」页签 · 「有效沟通」一档（T-0206，E-1137 第五节）：每位销售每周「有效 X 条、无效 Y 条」，不算百分比；
 * 另一块是超时被自动转走的条数按周走势。范围、判定、周怎么划见 packs/board/lib/eff-talk.ts / eff-talk-db.ts。
 * 点格子里的数进去看那些沟通（地址栏 eo= ek= es=），范围同「沟通」页签本来能看的。
 */
export default function BoardEffTalk({ 数, 周数, 钻 }: {
  数: 有效沟通数; 周数: number;
  钻: { 数: 钻取数; 人: string; 哪周: string; 状态: "ok" | "bad" | "" } | null;
}) {
  const sp = useSearchParams();
  const { 起, 换 } = usePendingParams();
  const [换着, start] = useTransition();
  const 改 = (k: Record<string, string | undefined>) => {
    const q = 起();
    for (const [a, v] of Object.entries(k)) { if (v) q.set(a, v); else q.delete(a); }
    q.delete("p");
    start(() => 换(q));
  };
  const 拼钻 = (q: URLSearchParams, 人: string, 周: string, 状: "ok" | "bad") => {
    q.set("eo", 人); q.set("ek", 周); q.set("es", 状); q.delete("p");
    if (!周) q.delete("ek");
    return q;
  };
  const 链 = (人: string, 周: string, 状: "ok" | "bad") => `/overview?${拼钻(new URLSearchParams(sp.toString()), 人, 周, 状).toString()}`;
  // href 给新标签页打开用；就地点的从最后一次发出去的地址拼，刚勾的人还没到也不丢
  const 点 = (人: string, 周: string, 状: "ok" | "bad") => (e: { preventDefault: () => void }) => { e.preventDefault(); start(() => 换(拼钻(起(), 人, 周, 状), true)); };
  const { 周们, 人们, 周合计, 合计 } = 数;
  const 没数 = 合计.有效 + 合计.无效 + 合计.转走 === 0;

  const 格 = (人: string, 周: string, g: { 有效: number; 无效: number }) =>
    !g.有效 && !g.无效 ? "—" : (
      <>
        {g.有效 ? <Link className="eff-n" href={链(人, 周, "ok")} scroll={false} onNavigate={点(人, 周, "ok")}>{g.有效.toLocaleString("zh-CN")}</Link> : <span className="eff-n">0</span>}
        <span className="eff-sep">/</span>
        {g.无效 ? <Link className="eff-n eff-bad" href={链(人, 周, "bad")} scroll={false} onNavigate={点(人, 周, "bad")}>{g.无效.toLocaleString("zh-CN")}</Link> : <span className="eff-n eff-bad">0</span>}
      </>
    );
  const 数格 = (n: number) => (n ? n.toLocaleString("zh-CN") : "—");

  const 钻名 = 钻 ? (人们.find((r) => r.id === 钻.人)?.名 ?? "—") : "";
  const 钻段 = 钻 ? (钻.哪周 ? `${周们.find((w) => w.起 === 钻.哪周)?.起 ?? ""} 起一周` : `最近 ${周数} 周`) : "";
  const 钻状 = 钻 ? (钻.状态 === "ok" ? "有效" : 钻.状态 === "bad" ? "无效" : "全部") : "";

  return (
    <>
      <div className="rtalk-bar wmod wmod-bar" role="group" aria-label="有效沟通筛选">
        <TalkKindSwitch 当前="eff" />
        <Segmented aria-label="看最近几周" value={周数} onChange={(v) => 改({ ew: Number(v) === 8 ? undefined : String(v), ek: undefined, eo: undefined, es: undefined })}
          options={周数们.map((n) => ({ value: n, label: `近 ${n} 周` }))} />
        {数.组选项.length > 1 && (
          <FilterSelect<string> className="rtalk-m fp-sel" aria-label="看哪一组" value={数.当前组} onChange={(v) => 改({ eg: v || undefined, ek: undefined, eo: undefined, es: undefined })}
            options={[{ value: "", label: "全部组" }, ...数.组选项]} popupMatchSelectWidth={false} />
        )}
      </div>
      <div className="btodo-wrap">
        <section className={`btodo-list${换着 ? " is-pending" : ""}`} aria-label="有效沟通" aria-busy={换着} data-testid="eff-talk">
          <div className="btodo-head">
            <b className="section-title">有效沟通<span className="card-count">（{没数 ? "—" : `有效 ${合计.有效.toLocaleString("zh-CN")} · 无效 ${合计.无效.toLocaleString("zh-CN")}`}）</span></b>
          </div>
          {没数 ? (
            <EmptyState title={`最近 ${周数} 周没有沟通记录`} hint="这一圈的人在这几周没记过沟通，也没有项目因超时被转走。" demo={false} />
          ) : (
            <>
              <周走势 周们={周们} 周合计={周合计} />
              <div className="eff-tbl-wrap">
                <table className="eff-tbl" data-testid="eff-table">
                  <thead>
                    <tr>
                      <th className="eff-who" scope="col">成员</th>
                      {周们.map((w, i) => <th key={w.起} scope="col" className={`eff-wk${i === 周们.length - 1 ? " eff-wk-last" : ""}`} aria-label={`${w.起} 起一周`}>{w.标}</th>)}
                      <th scope="col">合计</th>
                      <th scope="col">超时被转</th>
                    </tr>
                  </thead>
                  <tbody>
                    {人们.map((r, i) => (
                      <RowGroup key={r.id} 组={r.组 !== (人们[i - 1]?.组 ?? null) ? r.组 || "未分组" : null} 列数={周们.length + 3}>
                        <tr data-testid="eff-row">
                          <th scope="row" className="eff-who">{r.名}</th>
                          {r.各周.map((g, j) => (
                            <td key={周们[j].起} className={`eff-wk${j === 周们.length - 1 ? " eff-wk-last" : ""}`} aria-label={`${r.名} ${周们[j].起} 起一周：${数的写法(g)}`}>{格(r.id, 周们[j].起, g)}</td>
                          ))}
                          <td aria-label={`${r.名} 合计：${数的写法(r.合计)}`}>{格(r.id, "", r.合计)}</td>
                          <td>{数格(r.合计.转走)}</td>
                        </tr>
                      </RowGroup>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <th scope="row" className="eff-who">合计</th>
                      {周合计.map((g, j) => <td key={周们[j].起} className={`eff-wk${j === 周们.length - 1 ? " eff-wk-last" : ""}`}>{!g.有效 && !g.无效 ? "—" : `${g.有效.toLocaleString("zh-CN")} / ${g.无效.toLocaleString("zh-CN")}`}</td>)}
                      <td>{`${合计.有效.toLocaleString("zh-CN")} / ${合计.无效.toLocaleString("zh-CN")}`}</td>
                      <td>{数格(合计.转走)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              <p className="eff-note">格内「有效 / 无效」条数，周按北京时间周一算起；超时被转 = 超时未跟进被系统自动转走的项目数，算在转走那一刻的负责人名下。点数字看那些沟通。</p>
            </>
          )}
        </section>
        {钻 && (
          <section className={`btodo-list${换着 ? " is-pending" : ""}`} aria-label="沟通明细" data-testid="eff-drill">
            <div className="btodo-head">
              <b className="section-title">{钻名}的沟通<span className="card-count">（{钻段}，{钻状}，{钻.数.总数.toLocaleString("zh-CN")} 条）</span></b>
              <div className="btodo-head-r"><button type="button" className="link-plain link-strong" onClick={() => 改({ eo: undefined, ek: undefined, es: undefined })}>收起</button></div>
            </div>
            {钻.数.行.length === 0 ? (
              <EmptyState title="没有符合的沟通" hint="换一周或换成「有效 / 无效」看看。" demo={false} />
            ) : (
              <ul className="eff-drill-list">
                {钻.数.行.map((x) => (
                  <li key={x.id} className="eff-drill-i" data-testid="eff-drill-row">
                    <div className="eff-drill-top">
                      <time dateTime={x.时间} title={fmtDateTime(x.时间)}>{smartTime(x.时间)}</time>
                      <Link href={`/customers/${encodeURIComponent(x.客户id)}`}>{x.客户}<LinkPending /></Link>
                      <span>{x.方式}</span>
                      {x.无效原因 && <span className="eff-drill-bad">未计入：{x.无效原因}</span>}
                    </div>
                    <div className="eff-drill-txt">{x.内容 || "—"}</div>
                  </li>
                ))}
              </ul>
            )}
            {钻.数.总数 > 复盘列表每页 && (
              <Pagination className="rblk-pager" size="small" current={钻.数.页} pageSize={复盘列表每页} total={钻.数.总数} showSizeChanger={false} showTotal={(n) => `共 ${千分(n)} 条`}
                onChange={(p) => { const q = 起(); if (p > 1) q.set("p", String(p)); else q.delete("p"); start(() => 换(q)); }} />
            )}
          </section>
        )}
      </div>
    </>
  );
}

/**
 * 每周一根柱子：下面有效（蓝）、上面无效（灰）。「超时被转走」数的是项目、不是沟通条数，不是同一把尺，单独一小条摆在下面。
 * 高度用 SVG 百分比属性画（不写行内样式），颜色在 eff-talk.css 走图表令牌，深色自动换
 */
function 周走势({ 周们, 周合计 }: { 周们: 有效沟通数["周们"]; 周合计: 有效沟通数["周合计"] }) {
  const 顶 = Math.max(1, ...周合计.map((g) => g.有效 + g.无效));
  const 转顶 = Math.max(1, ...周合计.map((g) => g.转走));
  const 高 = (n: number, 满: number) => (n ? Math.max((n / 满) * 100, 3) : 0);
  return (
    <div className="eff-chart">
      <div className="eff-legend" aria-hidden><span><i className="is-ok" />有效</span><span><i className="is-bad" />无效</span></div>
      <ol className="eff-cols">
        {周们.map((w, i) => {
          const g = 周合计[i];
          const 说 = `${w.标}：有效 ${千分(g.有效)}，无效 ${千分(g.无效)}，超时被转走 ${千分(g.转走)}`;
          const 无 = 高(g.无效, 顶);
          const 效 = Math.min(高(g.有效, 顶), 100 - 无); // 无效再少也留得出一截
          return (
            <Tooltip key={w.起} trigger={["hover", "focus"]} title={<>{w.标}<br />有效 {千分(g.有效)}<br />无效 {千分(g.无效)}<br />超时被转走 {千分(g.转走)}</>}>
              <li className="eff-col" tabIndex={0} aria-label={说}>
                <svg className="eff-col-bar" aria-hidden>
                  {效 > 0 && <rect className="is-ok" x="0" width="100%" y={`${100 - 效}%`} height={`${效}%`} rx="3" />}
                  {无 > 0 && <rect className="is-bad" x="0" width="100%" y={`${100 - 效 - 无}%`} height={`${无}%`} rx="3" />}
                </svg>
                <span className="eff-col-x" aria-hidden>{w.标}</span>
                <span className="eff-col-moved" aria-hidden>
                  <svg className="eff-col-mini">{g.转走 > 0 && <rect x="0" width="100%" y={`${100 - 高(g.转走, 转顶)}%`} height={`${高(g.转走, 转顶)}%`} rx="3" />}</svg>
                  <b>{g.转走 ? 千分(g.转走) : ""}</b>
                </span>
              </li>
            </Tooltip>
          );
        })}
      </ol>
      <div className="eff-moved-cap" aria-hidden><i />超时被转走</div>
    </div>
  );
}

/** 同组的人挨着摆：组变了先出一行组名 */
function RowGroup({ 组, 列数, children }: { 组: string | null; 列数: number; children: React.ReactNode }) {
  return (
    <>
      {组 && <tr className="eff-grp"><th colSpan={列数} scope="colgroup">{组}</th></tr>}
      {children}
    </>
  );
}
