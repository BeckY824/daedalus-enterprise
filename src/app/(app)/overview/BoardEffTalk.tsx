"use client";

import { useMemo, useTransition } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Pagination, Segmented } from "antd";
import type { EChartsCoreOption } from "echarts/core";
import Chart from "@/components/Chart";
import EmptyState from "@/components/EmptyState";
import { LinkPending } from "@/components/NavProgress";
import FilterSelect from "@/components/FilterSelect";
import { palette } from "@/lib/palette";
import { 复盘列表每页 } from "@/lib/project/review-tabs";
import { 周数们, 数的写法, type 有效沟通数 } from "@/lib/project/eff-talk";
import type { 钻取数 } from "@/lib/project/eff-talk-db";
import { fmtDateTime, smartTime } from "@/lib/utils";
import { TalkKindSwitch } from "./BoardTopics";
import { 千分 } from "./data-fmt";

/**
 * 复盘页「沟通」页签 · 「有效沟通」一档（T-0206，E-1137 第五节）：每位销售每周「有效 X 条、无效 Y 条」，不算百分比；
 * 另一块是超时被自动转走的条数按周走势。范围、判定、周怎么划见 lib/project/eff-talk.ts / eff-talk-db.ts。
 * 点格子里的数进去看那些沟通（地址栏 eo= ek= es=），范围同「沟通」页签本来能看的。
 */
const 轴字 = { color: palette.textMuted, fontSize: 12 };

export default function BoardEffTalk({ 数, 周数, 钻 }: {
  数: 有效沟通数; 周数: number;
  钻: { 数: 钻取数; 人: string; 哪周: string; 状态: "ok" | "bad" | "" } | null;
}) {
  const router = useRouter();
  const sp = useSearchParams();
  const [换着, start] = useTransition();
  const 改 = (k: Record<string, string | undefined>) => {
    const q = new URLSearchParams(sp.toString());
    for (const [a, v] of Object.entries(k)) { if (v) q.set(a, v); else q.delete(a); }
    q.delete("p");
    const t = q.toString();
    start(() => router.replace(`/overview${t ? `?${t}` : ""}`, { scroll: false }));
  };
  const 链 = (人: string, 周: string, 状: "ok" | "bad") => {
    const q = new URLSearchParams(sp.toString());
    q.set("eo", 人); q.set("ek", 周); q.set("es", 状); q.delete("p");
    if (!周) q.delete("ek");
    return `/overview?${q.toString()}`;
  };
  const { 周们, 人们, 周合计, 合计 } = 数;
  const 没数 = 合计.有效 + 合计.无效 + 合计.转走 === 0;

  const option: EChartsCoreOption = useMemo(() => ({
    tooltip: { trigger: "axis", backgroundColor: palette.panel, borderColor: palette.lineSoft, textStyle: { color: palette.inkSoft, fontSize: 12 }, extraCssText: "box-shadow:var(--shadow-pop);border-radius:10px;" },
    legend: { top: 0, right: 0, textStyle: 轴字, itemWidth: 10, itemHeight: 10 },
    grid: { left: 36, right: 12, top: 32, bottom: 24 },
    xAxis: { type: "category", data: 周们.map((w) => w.标), axisLabel: 轴字, axisLine: { lineStyle: { color: palette.line } }, axisTick: { show: false } },
    yAxis: { type: "value", minInterval: 1, axisLabel: 轴字, splitLine: { lineStyle: { color: palette.lineSoft } } },
    series: [
      { name: "有效", type: "bar", stack: "沟通", barMaxWidth: 22, itemStyle: { color: palette.success }, data: 周合计.map((g) => g.有效) },
      { name: "无效", type: "bar", stack: "沟通", barMaxWidth: 22, itemStyle: { color: palette.textFaint }, data: 周合计.map((g) => g.无效) },
      { name: "超时被转走", type: "line", symbolSize: 6, itemStyle: { color: palette.warning }, lineStyle: { color: palette.warning, width: 2 }, data: 周合计.map((g) => g.转走) },
    ],
  }), [周们, 周合计]);

  const 格 = (人: string, 周: string, g: { 有效: number; 无效: number }) =>
    !g.有效 && !g.无效 ? "—" : (
      <>
        {g.有效 ? <Link className="eff-n" href={链(人, 周, "ok")} scroll={false}>{g.有效.toLocaleString("zh-CN")}</Link> : <span className="eff-n">0</span>}
        <span className="eff-sep">/</span>
        {g.无效 ? <Link className="eff-n eff-bad" href={链(人, 周, "bad")} scroll={false}>{g.无效.toLocaleString("zh-CN")}</Link> : <span className="eff-n eff-bad">0</span>}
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
              <div className="eff-chart"><Chart option={option} height={220} /></div>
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
                onChange={(p) => { const q = new URLSearchParams(sp.toString()); if (p > 1) q.set("p", String(p)); else q.delete("p"); start(() => router.replace(`/overview?${q.toString()}`, { scroll: false })); }} />
            )}
          </section>
        )}
      </div>
    </>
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
