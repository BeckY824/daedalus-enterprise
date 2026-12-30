"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import PerUserRatesCard from "@/packs/finance/ui/settings/seg/PerUserRates";
import type { 提成范围, 按人提成比例 } from "@/packs/finance/lib/commission";
import type { 公式设置 } from "@/packs/finance/lib/commission-formula-words";
import type { 存结果 } from "@/app/(app)/settings/seg/project-shared";
import { 动作出错话 } from "@/lib/stale-deploy";

/**
 * 财务的「提成比例」栏（T-0697，Even E-1486 第 4 点 B）：两位财务进设置只有个人几栏，没有「项目模式」，这里单开一栏只放「提成比例 · 按人设置」那一张卡
 * （底价比例、溢价比例、结算金额比例、结算口径、按人的公式）。业务线三套（含灰字占位）、提成金额、分配、更正这里没有，也不下发。
 */
export type 财务提成比例 = { 人们: { id: string; name: string; 范围: 提成范围; 停用?: true }[]; 比例: 按人提成比例; 开关?: { 每人选: boolean; 隐底价: boolean }; 项目数?: Record<string, { 没固定: number; 已固定: number }>; 公式?: 公式设置 };

export default function FinanceRatesTab({ value }: { value: 财务提成比例 }) {
  const router = useRouter();
  const [忙, set忙] = useState(0);
  const 存 = async <T extends 存结果>(f: () => Promise<T>) => {
    set忙((n) => n + 1);
    try {
      const r = await f();
      if (r.ok) router.refresh();
      return r;
    } catch (出错) {
      return { ok: false as const, error: 动作出错话(出错, "没改成，请稍后再试") };
    } finally {
      set忙((n) => n - 1);
    }
  };
  return <PerUserRatesCard {...value} 能改 忙={忙 > 0} 存={存} />;
}
