"use client";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { fmtDateTime } from "@/lib/utils";
import type { 开关改动 } from "@/app/(app)/settings/switch-actions";
import type { 开关键 } from "@/lib/enterprise/switch-table";

/** 卡里自己读到的状态挂到段头去（不另读一遍；卡保存后状态跟着变） */
export function HeadBadge({ 段, children }: { 段: string; children: ReactNode }) {
  const [位, set位] = useState<Element | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    set位(document.querySelector(`[data-seg-head="${段}"]`));
  }, [段]);
  return 位 ? createPortal(children, 位) : null;
}

export type 上次表 = Extract<开关改动, { ok: true }>["上次"];
export const 上次Ctx = createContext<{ 表: 上次表; 要: (k: 开关键, 值: boolean) => void } | null>(null);

/** 开关下那一行；没记录、比不出、看不到的人：什么也不写 */
export function LastLine({ k, 值 }: { k: 开关键; 值: boolean }) {
  const ctx = useContext(上次Ctx);
  const 要 = ctx?.要;
  useEffect(() => 要?.(k, 值), [要, k, 值]);
  const x = ctx?.表[k];
  if (!x || "比不出" in x) return null;
  return <p className="muted org-rule-say set-last" data-testid="set-last">上次：{x.谁} · {Number(fmtDateTime(x.at).slice(5, 7))} 月 {Number(fmtDateTime(x.at).slice(8, 10))} 日 {fmtDateTime(x.at).slice(11, 16)}</p>;
}
