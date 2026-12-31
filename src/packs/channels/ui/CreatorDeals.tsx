"use client";
/** 渠道看板下面「创建人成交」那张表（T-1477）：按项目创建人归，不算个人的合成一行、点开看每笔。口径见 packs/channels/lib/creator-deals.ts */
import { useMemo, useState } from "react";
import Link from "next/link";
import { 合计文字 } from "@/lib/currency";
import { 按币种合计 } from "@/lib/money-sum";
import { beijingDay } from "@/lib/business-clock";
import type { 档 } from "@/packs/channels/lib/channel-dash";
import { 人名, 算创成表, type 创成底, type 创成行 } from "@/packs/channels/lib/creator-deals";
import { LinkPending } from "@/components/NavProgress";

const 数 = (n: number) => n.toLocaleString("zh-CN");
const 额 = (钱: 创成行["钱"]) => (钱?.length ? 合计文字(钱) : "—");

export default function CreatorDeals({ 底, 期, 渠道们, 换着 = false }: { 底: 创成底; 期: 档; 渠道们: { id: string }[]; 换着?: boolean }) {
  const [开, set开] = useState(false);
  const 表 = useMemo(() => 算创成表(底, 期, new Set(渠道们.map((c) => c.id))), [底, 期, 渠道们]);
  if (!表.行.length && !表.离前) return null;
  const 格 = (r: 创成行) => (
    <>
      <td>{数(r.线索)}</td>
      <td>{数(r.单)}</td>
      <td className={!r.部分 && 额(r.钱) === "—" ? "muted" : undefined}>{r.部分 && 额(r.钱) === "—" ? "金额看不到" : 额(r.钱)}{r.部分 && 额(r.钱) !== "—" && <small>部分金额看不到</small>}</td>
    </>
  );
  const 离 = 表.离前;
  return (
    <section className="card creator-deals" aria-label="创建人成交" aria-busy={换着 || undefined} data-testid="creator-deals">
      <b className="section-title">创建人成交</b>
      <table>
        <thead>
          <tr><th>创建人</th><th>线索</th><th>成交单<small>不含异常状态</small></th><th>成交金额</th></tr>
        </thead>
        <tbody>
          {表.行.map((r) => (
            <tr key={r.id}><th scope="row">{r.名}</th>{格(r)}</tr>
          ))}
          {离 && (
            <tr data-testid="creator-deals-before">
              <th scope="row">
                <button type="button" className="link-plain" aria-expanded={开} onClick={() => set开(!开)}>{离.名}</button>
              </th>
              {格(离)}
            </tr>
          )}
          {离 && 开 && (
            <tr className="creator-deals-detail">
              <td colSpan={4}>
                <ul data-testid="creator-deals-list">
                  {离.单们.map((d) => (
                    <li key={d.id}>
                      <Link href={`/projects/${d.id}`} prefetch={false}>{d.名}<LinkPending /></Link>
                      <span>{人名(底, d.creatorId)} · {beijingDay(new Date(d.成交时刻))} 成交{d.钱 ? ` · ${额(按币种合计([d.钱]))}` : ""}</span>
                    </li>
                  ))}
                  {离.看不到 > 0 && <li><span>另有 {数(离.看不到)} 单您看不到</span></li>}
                  {离.没成交.map((u) => (
                    <li key={u.id}><span>{u.名}建的、没成交的线索 {数(u.数)} 条</span></li>
                  ))}
                </ul>
              </td>
            </tr>
          )}
        </tbody>
        <tfoot>
          <tr data-testid="creator-deals-total"><th scope="row">合计</th>{格(表.合计)}</tr>
        </tfoot>
      </table>
    </section>
  );
}
