"use client";
/**
 * 企业版项目模式首页最下面一行小字指标（12-25 用户选甲：问候 → 待办那句 → 输入框 → 快捷问 → 数字）：
 * 摆哪几张、口径、卡名、颜色都在 lib/project/home-cards.ts；口径在悬停提示和读屏名字里（不占版面）；
 * 数是 page.tsx 用 数首页卡() 这一刻查出来的，和点进去那一页用同一组条件、同一圈人，所以卡上几个、点进去就是几行。
 * 没开的指标（3 天内回公海、客户回收没开）不摆；是 0 的照摆、字淡；取数出错照摆「—」，点开说刷新再试。样子在 20-home-final.css 的 .home-cards。
 *
 * 2026-11 PR5b（原型 home.kpi「点卡原地展开，不再整页骨架」）：点数不整页跳 /projects，原地长开一行「看这 N 个项目 ›」+「收起」。
 * 同一时刻只展开一个；Esc / 再点一下 / 「收起」收回。
 */
import { RightOutlined } from "@/components/icons";
import { useState } from "react";
import Link from "next/link";
import { Tooltip } from "antd";
import { LinkPending } from "@/components/NavProgress";
import CountUp from "@/components/CountUp";
import { 首页摆的卡, 首页卡口径, 首页卡色, 首页卡链接带起算, type 首页卡数 } from "@/lib/project/home-cards";

/** 卡在页底，手机上点开那一段落在底栏后面：展开时滚到看得见。底栏那一截在样式里用 scroll-margin 让开；
 *  block: "nearest" 只要整段在视口里就不滚、不看 scroll-margin（Chrome），所以自己量，被压住才按底边对齐 */
const 露出来 = (e: HTMLElement | null) => {
  if (e && e.getBoundingClientRect().bottom + (parseFloat(getComputedStyle(e).scrollMarginBottom) || 0) > window.innerHeight) e.scrollIntoView?.({ block: "end" });
};

export default function HomeCards({ 数 }: { 数: 首页卡数 }) {
  const [开着, set开着] = useState<string | null>(null);
  return (
    <aside className="home-cards" aria-label="项目指标" onKeyDown={(e) => { if (e.key === "Escape") set开着(null); }}>
      {首页摆的卡.map((键) => {
        const { 名, 说明 } = 首页卡口径[键];
        // 3 天内回公海按客户数；客户回收没开时没有这个数，写「—」（1215A-16）
        const 无数 = 数[键] === undefined && 键 === "due-soon";
        // 取数出错和没开回收分开说（出错只是这一刻没读出来，刷新再试）
        const 读失败 = 无数 && !!数.没读出来?.includes(键);
        if (无数 && !读失败) return null;
        const 无数话 = "没读出来，刷新再试";
        const n = 数[键] ?? 0;
        const 单位 = 键 === "due-soon" ? "客户" : "项目";
        // 有数才着色：快要处理的标橙、正向类标绿；0 就是个灰数。红色只留给已经过期的，这几张都没有
        const 口径 = `${说明}（按${单位}数）`;
        const 色 = n > 0 ? 首页卡色[键] : undefined;
        const 开 = 开着 === 键;
        return (
          <div key={键} className={`home-kpi-card${n === 0 ? " is-zero" : ""}${色 ? ` home-card-${色}` : ""}${开 ? " is-open" : ""}`}>
            <Tooltip title={口径} trigger={["hover", "focus"]} mouseEnterDelay={0.3}>
              <button
                type="button"
                className="home-kpi-head"
                aria-expanded={开}
                aria-label={`${名} ${无数 ? 无数话 : `${n} 个`}，${口径}，${开 ? "收起" : "展开"}`}
                onClick={() => set开着(开 ? null : 键)}
              >
                <span className="home-card-k">{名}</span>
                <b className={`home-card-v${色 === "soon" ? " home-kpi-soon" : ""}`}>
                  {无数 ? "—" : <CountUp 值={n} 记号={`home-card:${键}`} />}
                </b>
              </button>
            </Tooltip>
            {开 && (
              <div className="home-kpi-body" ref={露出来}>
                {无数 ? <span className="muted home-kpi-go">{无数话}</span> : (
                  <Link href={首页卡链接带起算(键, 数.起算)} className="link-strong home-kpi-go">
                    {n > 0 ? <>看这 {n} 个{单位} <RightOutlined aria-hidden /></> : <>去{单位}页 <RightOutlined aria-hidden /></>}
                    <LinkPending />
                  </Link>
                )}
                <button type="button" className="home-kpi-close" onClick={() => set开着(null)}>收起</button>
                {/* 触屏没有悬停：口径在展开里写出来（读屏名字里已经有，这里不重复念） */}
                <span className="home-kpi-why" aria-hidden="true">{口径}</span>
              </div>
            )}
          </div>
        );
      })}
    </aside>
  );
}
