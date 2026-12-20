"use client";

import { useEffect, useState } from "react";
import { Button } from "antd";
import EmptyState from "@/components/EmptyState";
import { 滚法 } from "@/lib/reduced-motion";

/**
 * 看板右边还有几列没整列露出来（11-01 会议 C12「加横向滚动条和『→ 还有 N 列』的提示」），以及看板有没有横向溢出。
 * 滚动、框变宽窄、列变了都重算；滑一列 = 把右边第一列没露全的整列滑进来，点几下到头。
 * 到头时按钮要藏起来：焦点正在它上面就先挪到看板框上（tabIndex -1，只接程序焦点），不让焦点掉到 body
 */
/** 看板右沿渐隐的宽（和 globals.css .pipe-fade-right 的 48px 一致）：滑过来的那一列整列落在渐隐外 */
const 渐隐宽 = 48;
export function useKanbanMoreCols(框: React.RefObject<HTMLDivElement | null>, 列们: unknown, 钮?: React.RefObject<HTMLButtonElement | null>): [number, () => void, boolean] {
  const [n, setN] = useState(0);
  const [溢出, set溢出] = useState(false);
  const 没露全的 = (el: HTMLDivElement) => {
    const 右 = el.getBoundingClientRect().right;
    return Array.from(el.children).filter((c) => c.getBoundingClientRect().right > 右 + 1);
  };
  useEffect(() => {
    const el = 框.current;
    if (!el) return; // 提示只在看板里显示，切回看板时重算
    const 算 = () => {
      const 剩 = 没露全的(el).length;
      if (剩 === 0 && 钮?.current && document.activeElement === 钮.current) {
        if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
        el.focus({ preventScroll: true });
      }
      setN(剩);
      set溢出(el.scrollWidth > el.clientWidth + 1);
    };
    算();
    el.addEventListener("scroll", 算, { passive: true });
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(算);
    ro?.observe(el);
    return () => {
      el.removeEventListener("scroll", 算);
      ro?.disconnect();
    };
  }, [框, 列们, 钮]);
  const 滑 = () => {
    const el = 框.current;
    const 下一列 = el && 没露全的(el)[0];
    if (!el || !下一列) return;
    el.scrollBy({ left: 下一列.getBoundingClientRect().right - el.getBoundingClientRect().right + 渐隐宽, behavior: 滚法() });
  };
  return [n, 滑, 溢出];
}

/** 看板列底「再看 N 个」（11-12 每列各自取数）：左边写已显示几个 / 一共几个，右边次级小按钮；摆全了不画。加载中禁用、读屏报忙 */
export function 列底再看({ 名, 已, 总, 取中, 错, 点 }: { 名: string; 已: number; 总: number; 取中: boolean; 错?: string; 点: () => void }) {
  if (已 >= 总) return null;
  const 下批 = Math.min(20, 总 - 已);
  return (
    <div className="pipe-more">
      {错 ? <span className="pipe-more-n pipe-more-err" role="alert" title={错}>{错}</span> : <span className="pipe-more-n">已显示 {已} / {总}</span>}
      <Button size="small" loading={取中} disabled={取中} aria-busy={取中} aria-label={`${名}：再看 ${下批} 个，已显示 ${已} / ${总}`} onClick={点}>
        再看 {下批} 个
      </Button>
    </div>
  );
}

/** 搜索时 0 个结果的看板空状态（12-16）：项目页写「没有搜到「词」」；客户页（词对得上客户、名下没有项目）写「没有对得上的项目」。有别的筛选在就提醒，项目页再给「去掉其他筛选再搜」 */
export function 看板搜索无结果({ 词, 客户页, 其他筛选在, 只留搜索词 }: { 词: string; 客户页: boolean; 其他筛选在: boolean; 只留搜索词: () => void }) {
  return (
    <div className="pipe-none" data-testid="pipe-search-none">
      <EmptyState demo={false} title={客户页 ? "没有对得上的项目" : `没有搜到「${词}」`} hint={其他筛选在 ? "当前还带着别的筛选" : "换个词试试"}
        primary={其他筛选在 && !客户页 ? { label: "去掉其他筛选再搜", onClick: 只留搜索词 } : undefined} />
    </div>
  );
}

export function 看板搜到几个({ n }: { n: number }) {
  return <div className="pipe-found" role="status">搜到 {n} 个项目</div>;
}
