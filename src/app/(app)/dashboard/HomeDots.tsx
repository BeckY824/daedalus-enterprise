"use client";
/**
 * 顶栏一行 28 颗小点（12-25 用户选设计稿），点开浮层看原来那张大点阵和本周对比。
 * 数和大图同一份（跟进点阵），取不到就整块不摆。键盘：回车打开，焦点落到今天那一格，Esc 收起、焦点回钮。
 */
import { useEffect, useRef, useState } from "react";
import { Popover } from "antd";
import FollowDots from "@/components/FollowDots";
import { 周比话, 点阵天数, type 点阵 } from "@/lib/project-core/follow-dots";

export default function HomeDots({ 取 }: { 取: () => Promise<点阵 | null> }) {
  const [数, set数] = useState<点阵 | null>(null);
  const [开, set开] = useState(false);
  const 钮 = useRef<HTMLButtonElement>(null);
  const 层 = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let 作废 = false;
    取().then((r) => { if (!作废) set数(r); }).catch(() => {});
    return () => { 作废 = true; };
  }, [取]);
  // 28 天一条都没有：一排空点没意义，不摆（12-25 用户）
  if (!数 || 数.天.every((d) => !d.档)) return null;
  return (
    <Popover
      open={开}
      onOpenChange={set开}
      trigger="click"
      placement="bottomLeft"
      classNames={{ root: "home-dots-pop" }}
      afterOpenChange={(v) => { if (v) 层.current?.querySelector<HTMLElement>(".fdots-cell[tabindex='0']")?.focus({ preventScroll: true }); }}
      content={<div ref={层} onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); set开(false); 钮.current?.focus(); } }}><FollowDots 数={数} /></div>}
    >
      <button
        ref={钮} type="button" className="home-dots" aria-haspopup="dialog" aria-expanded={开}
        aria-label={`近 ${点阵天数} 天跟进节奏，${周比话(数.本周, 数.上周同期)}`}
        onKeyDown={(e) => { if (e.key === "Escape" && 开) { e.preventDefault(); set开(false); } }}
      >
        <span className="home-dots-l">{点阵天数} 天跟进</span>
        <span className="home-dots-row" aria-hidden>{数.天.map((d) => <i key={d.日} className={d.档 ? `l${d.档}` : undefined} />)}</span>
      </button>
    </Popover>
  );
}
