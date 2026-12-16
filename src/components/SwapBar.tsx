"use client";

import type { 同换 } from "@/components/swap-store";
import { 说明句 } from "@/lib/swap-state";

/** 几张卡换人的那一行：选范围 / 核对中 / 失败重试 / 换好了说一句。清单顶上挂一份；单张卡自己的那份挂在候选下面 */
export default function SwapBar({ 同换 }: { 同换: 同换 }) {
  const { 状态, 发, 新令 } = 同换;
  const 话 = 说明句(状态);
  const w = 状态.换;
  if (!话) return null;
  return (
    <div className="pbat-swap-note" role="status" data-testid="pbat-swap-note">
      <span className="pbat-swap-t">{话}</span>
      {w?.阶段 === "选" && (
        <>
          <button type="button" className="prop-ok pbat-swap-all" data-testid="swap-all" onClick={() => 发({ 类: "开始", 全: true, 令: 新令() })}>{w.范围.length} 张一起换</button>
          <button type="button" className="cli-link pbat-swap-undo" data-testid="swap-one" onClick={() => 发({ 类: "开始", 全: false, 令: 新令() })}>只换这一张</button>
        </>
      )}
      {w?.阶段 === "败" && <button type="button" className="cli-link" data-testid="swap-retry" onClick={() => 发({ 类: "重试", 令: 新令() })}>重试</button>}
      {w && <button type="button" className="cli-link" data-testid="swap-cancel" onClick={() => 发({ 类: "取消" })}>取消</button>}
    </div>
  );
}
