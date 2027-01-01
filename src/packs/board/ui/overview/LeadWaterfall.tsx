"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Tooltip } from "antd";
import EmptyState from "@/components/EmptyState";
import Section from "@/components/kit/Section";
import { InfoTip } from "@/components/SchemeC";
import type { 线索节点格 } from "@/packs/board/ui/overview/project-stats";
import { 后售培育名 } from "@/lib/project-core/stage-dict";
import { 千分 } from "@/packs/board/ui/overview/data-fmt";

/**
 * 复盘页 · 线索瀑布（P15；10-29 定稿：横向瀑布要看得出每个节点流出去多少）：和左边的漏斗并排。
 * 线索阶段各节点（潜客培育 → 后售培育 → 线索验证 → 线索推进，节点名取 nodes.ts；后售培育是从潜客培育里拆出来的一行，P-界面-65）横着一条接一条往右垒，每条拆成六段：
 * 还停着的、线索流失、判无效、项目合并、重复线索（这两样从线索流失里拆出来，同看板两列，P-界面-66）、退回公海（口径见 project-stats.ts 线索节点of）；
 * 再垒一条「已转商机」，最后一条是线索合计。
 * 不画网格线和坐标轴：一行一条，每段从前面几条加起来的地方起；悬停 / 键盘走到这一行，提示框报各段几个，行尾写这一条一共几个。
 */
/** 后售培育那一行（project-stats.ts 后售行名）悬停多写的一句：它从潜客培育里拆出来、按什么算（各进程的项目那张图同一句） */
export const 后售悬停字 = "客户已有订单阶段或交付结清的项目";

/**
 * 一行图的提示（瀑布、各进程、走势共用）：悬停和键盘走到都出，读屏读同样几行字。
 */
export function 图提示({ 行, className, children }: { 行: string[]; className: string; children: ReactNode }) {
  return (
    <Tooltip title={<span className="chart-tip">{行.join("\n")}</span>} trigger={["hover", "focus"]}>
      <div className={className} tabIndex={0} role="img" aria-label={行.join("，")}>{children}</div>
    </Tooltip>
  );
}

/**
 * 每条拆成哪几段、什么颜色（类名在 06-visual-system.css，只取 --chart-* 令牌）：停着的浅蓝，线索流失红，
 * 判无效 / 项目合并 / 重复线索 / 退回公海是灰的深浅（哪种看悬停），转商机中蓝，合计深蓝。悬停只列有数的那几段（停在这里照列）
 */
const 段们 = [
  { 键: "count", 名: "停在这里", 类: "wf-stay" },
  { 键: "流失", 名: "线索流失", 类: "wf-loss" },
  { 键: "判无效", 名: "判无效", 类: "wf-out1" },
  { 键: "项目合并", 名: "项目合并", 类: "wf-out2" },
  { 键: "重复线索", 名: "重复线索", 类: "wf-out3" },
  { 键: "退回公海", 名: "退回公海", 类: "wf-out4" },
] as const;
/** 老的返回（还没带拆出的两样）当 0，不画成 NaN */
const 段数 = (n: 线索节点格, 键: (typeof 段们)[number]["键"]) => n[键] ?? 0;

/** 每段至少画这么宽，段和段之间留的缝（px） */
const 最小宽 = 6, 缝 = 2;
/**
 * 一行里几段各画在哪（px）：按数的比例分宽，太小的段补到看得见，补的那点从同一行宽的段里让，所以谁也盖不住谁；
 * 整行超出条尾就整组往左收，不顶到行尾的数。宽 = 条的实际宽
 */
export function 排段(数们: number[], 底: number, 合计: number, 宽: number): { x: number; 宽: number }[] {
  const 至少 = 最小宽 + 缝, 总 = Math.max((数们.reduce((s, v) => s + v, 0) / 合计) * 宽, 数们.length * 至少);
  const 定小 = new Set<number>();
  let 份 = 0;
  for (;;) {
    const 剩数 = 数们.reduce((s, v, i) => (定小.has(i) ? s : s + v), 0);
    份 = 剩数 > 0 ? (总 - 定小.size * 至少) / 剩数 : 0;
    const 新小 = 数们.findIndex((v, i) => !定小.has(i) && v * 份 < 至少);
    if (新小 < 0) break;
    定小.add(新小);
  }
  let x = Math.max(0, Math.min((底 / 合计) * 宽, 宽 - 总));
  return 数们.map((v, i) => {
    const w = 定小.has(i) ? 至少 : v * 份, 段 = { x, 宽: w - 缝 };
    x += w;
    return 段;
  });
}

export default function LeadWaterfall({ 节点, 转商机, 说明 }: { 节点: 线索节点格[]; 转商机: number; 说明: string }) {
  const 有数 = 转商机 > 0 || 节点.some((n) => 段们.some((d) => 段数(n, d.键) > 0)); // 先空后有数据时要重新挂量宽
  const 图 = useRef<HTMLDivElement>(null);
  const [条宽, set条宽] = useState(270); // 首屏先按这个宽排，挂上再量；没量到时靠 viewBox 拉满，不会短一截
  useLayoutEffect(() => {
    const e = 图.current?.querySelector(".wf-track");
    if (!e) return;
    const 量 = () => { const w = Math.round(e.getBoundingClientRect().width); if (w > 0) set条宽(w); };
    量();
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(量);
    ro?.observe(e);
    return () => ro?.disconnect();
  }, [有数]);
  const 条数 = 节点.map((n) => 段们.reduce((s, d) => s + 段数(n, d.键), 0));
  const 停到 = 条数.reduce((s, v) => s + v, 0);
  const 合计 = 停到 + 转商机;
  const 行们 = [
    ...节点.map((n, i) => ({
      名: n.node as string,
      底: 条数.slice(0, i).reduce((s, v) => s + v, 0),
      数: 条数[i],
      段: 段们.map((d) => ({ 类: d.类, v: 段数(n, d.键) })),
      提示: [
        `${n.node} · 共 ${千分(条数[i])} 个`,
        ...(n.node === 后售培育名 ? [后售悬停字] : []),
        ...段们.filter((d) => d.键 === "count" || 段数(n, d.键) > 0).map((d) => `${d.名} ${千分(段数(n, d.键))} 个`),
      ],
    })),
    { 名: "已转商机阶段", 底: 停到, 数: 转商机, 段: [{ 类: "wf-conv", v: 转商机 }], 提示: ["已转商机阶段", `${千分(转商机)} 个`] },
    { 名: "线索合计", 底: 0, 数: 合计, 段: [{ 类: "wf-total", v: 合计 }], 提示: ["线索合计", `${千分(合计)} 个`] },
  ];
  const 图例 = [
    ...段们.filter((d) => 节点.some((n) => 段数(n, d.键) > 0)),
    ...(转商机 > 0 ? [{ 名: "已转商机阶段", 类: "wf-conv" }] : []),
  ];

  return (
    <div className="rv-blk pfun-card">
    <Section 标题={<>线索瀑布 <InfoTip text={说明} label="线索瀑布说明" /></>}>
      {合计 > 0 ? (
        <>
          <ul className="wf-legend">
            {图例.map((d) => <li key={d.名}><i className={`wf-dot ${d.类}`} aria-hidden="true" />{d.名}</li>)}
          </ul>
          <div className="wf" ref={图}>
            {行们.map((r) => {
              const 有的 = r.段.filter((d) => d.v > 0), 位 = 排段(有的.map((d) => d.v), r.底, 合计, 条宽);
              return (
                <图提示 key={r.名} 行={r.提示} className="wf-row">
                  <span className="wf-name">{r.名}</span>
                  <svg className="wf-track" viewBox={`0 0 ${条宽} 10`} preserveAspectRatio="none" aria-hidden="true">
                    {有的.map((d, i) => <rect key={d.类} className={d.类} x={位[i].x} width={位[i].宽} height="100%" rx="5" />)}
                  </svg>
                  <b className={r.数 ? "wf-n" : "wf-n is-zero"}>{千分(r.数)}</b>
                </图提示>
              );
            })}
          </div>
        </>
      ) : (
        <EmptyState title="没有线索阶段的项目" hint="新建一条线索，这里按潜客培育、后售培育、线索验证、线索推进垒出来，流失、判无效、项目合并、重复线索、退回公海也拆开看。" demo={false} />
      )}
    </Section>
    </div>
  );
}
