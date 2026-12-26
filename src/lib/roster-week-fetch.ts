"use client";
import { useEffect, useState } from "react";

/** 「本周要跟」那份的拉取状态：未拉 / 在拉 / 失败 / 好了 */
export type 周状态 = "未拉" | "在拉" | "失败" | "好了";
export type 周数据<R> = { weekRows: R[]; weekTotal: number; 周组数?: Partial<Record<string, number>> };

/**
 * 点开「本周」页签才拉 /api/roster/customers?week=1（F-085 复审必改 A）。
 * - 开 = 当前在「本周」页签且企业版名单带 weekEnabled；依赖 data：名单刷新了重拉
 * - 每次开始拉前先清空旧数据、标「在拉」；切走 / 换依赖 / 卸载时标「作废」，晚到的旧响应不写入
 * - 失败（非 2xx、断网、体不对）标「失败」，调 重试() 再拉一次
 */
export function useWeekFetch<R>(开: boolean, data: unknown): { 周: 周数据<R> | null; 状态: 周状态; 重试: () => void } {
  const [周, set周] = useState<周数据<R> | null>(null);
  const [状态, set状态] = useState<周状态>("未拉");
  const [次, set次] = useState(0);
  useEffect(() => {
    if (!开) return;
    let 作废 = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 拉取开始前的状态切换，外部请求同步
    set周(null);
    set状态("在拉");
    fetch("/api/roster/customers?week=1", { cache: "no-store", headers: { accept: "application/json" } })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (作废) return;
        if (j && Array.isArray(j.weekRows)) { set周(j); set状态("好了"); } else set状态("失败");
      })
      .catch(() => { if (!作废) set状态("失败"); });
    return () => { 作废 = true; set周(null); set状态("未拉"); };
  }, [开, data, 次]);
  return { 周, 状态, 重试: () => set次((n) => n + 1) };
}

/** 本周页签空表时写什么；null = 不是空态该写这句（交给原来的「这一周没有排好的跟进」） */
export function 本周空态文案(weekEnabled: boolean, 状态: 周状态): string | null {
  if (!weekEnabled || 状态 === "好了") return null;
  return 状态 === "失败" ? "本周要跟没取到，点一下重试" : "正在取本周要跟…";
}
