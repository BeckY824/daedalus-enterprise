"use client";
/**
 * 跟进活跃点阵（T-1093）：最近 28 天每天一格，颜色深浅按当天条数分 4 档，旁边一句本周对上周同期。悬停 / 手机点一下说哪天几条。
 * 数由服务端算好（lib/project-core/follow-dots.ts），这里只画。
 */
import { useEffect, useRef, useState } from "react";
import { Tooltip } from "antd";
import { 周比话, 点阵天数, type 点阵 } from "@/lib/project-core/follow-dots";

function Body里面({ 数 }: { 数: 点阵 }) {
  /** 整块只占一次 Tab：停在这一格（默认今天），方向键移动 */
  const [停, set停] = useState(数.天.length - 1);
  const 走 = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const 格们 = [...e.currentTarget.querySelectorAll<HTMLButtonElement>(".fdots-cell")];
    const 现 = 格们.indexOf(e.target as HTMLButtonElement);
    if (现 < 0 || e.altKey || e.ctrlKey || e.metaKey) return;
    // 一行几格随宽度变（14 / 28），现量
    const 列 = getComputedStyle(e.currentTarget).gridTemplateColumns.split(" ").length;
    const 去 = { ArrowLeft: 现 - 1, ArrowRight: 现 + 1, ArrowUp: 现 - 列, ArrowDown: 现 + 列, Home: 0, End: 格们.length - 1 }[e.key];
    if (去 === undefined) return;
    e.preventDefault();
    格们[去]?.focus();
  };
  return (
    <>
      <div>
        <div className="fdots-t">近 {点阵天数} 天跟进节奏</div>
        <div className="fdots-s">{周比话(数.本周, 数.上周同期)}</div>
      </div>
      <div className="fdots-grid" role="group" aria-label="每天条数，方向键移动" onKeyDown={走}>
        {数.天.map((d, i) => {
          const 话 = `${d.日} · ${d.条} 条`;
          return (
            // 不挂 click 触发：点下去先聚焦打开，紧跟的 click 会把它又关掉
            <Tooltip key={d.日} title={话} trigger={["hover", "focus"]}>
              <button
                type="button" className="fdots-cell" aria-label={话} tabIndex={i === 停 ? 0 : -1}
                onFocus={() => set停(i)}
                // 有的手机浏览器点按钮不给焦点，自己补上
                onClick={(e) => e.currentTarget.focus()}
              >
                <i className={d.档 ? `l${d.档}` : undefined} />
              </button>
            </Tooltip>
          );
        })}
      </div>
    </>
  );
}

export default function FollowDots({ 数 }: { 数: 点阵 }) {
  return (
    <section className="wmod fdots" aria-label="跟进节奏">
      <div className="fdots-in"><Body里面 数={数} /></div>
    </section>
  );
}

/** 首页用：滚进视口才取，不占首开的查询；取不到就整块不摆 */
export function LazyFollowDots({ 取 }: { 取: () => Promise<点阵 | null> }) {
  const 盒 = useRef<HTMLElement>(null);
  const [数, set数] = useState<点阵 | null | undefined>(undefined);
  useEffect(() => {
    let 作废 = false;
    const 看 = new IntersectionObserver((们) => {
      if (!们.some((x) => x.isIntersecting)) return;
      看.disconnect();
      取().then((r) => { if (!作废) set数(r); }).catch(() => { if (!作废) set数(null); });
    });
    if (盒.current) 看.observe(盒.current);
    return () => { 作废 = true; 看.disconnect(); };
  }, [取]);
  if (数 === null) return null;
  return (
    <section ref={盒} className="wmod fdots" aria-label="跟进节奏">
      <div className="fdots-in">{数 && <Body里面 数={数} />}</div>
    </section>
  );
}
