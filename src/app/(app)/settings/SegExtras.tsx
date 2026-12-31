"use client";

/**
 * 设置页几件小东西（T-1100）：段头右侧的状态位（凭据自检）、开关下的「上次：谁 · 几点」、页顶返回、右侧按「只看开关」摆哪些段。
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import { ArrowLeftOutlined } from "@/components/icons";
import { fmtDateTime } from "@/lib/utils";
import { 进设置前 } from "@/lib/list-return";
import { useBackFrom } from "@/components/BackToList";
import { 是左栏页返回 } from "@/lib/record-from";
import { 读开关改动, type 开关改动 } from "./switch-actions";
import type { 开关键 } from "@/lib/enterprise/switch-table";

/** 段头右侧的空位；卡里用 HeadBadge 往这里放 */
export function 段头位({ 段 }: { 段: string }) {
  return <div className="set-sec-badges" data-seg-head={段} />;
}

/** 卡里自己读到的状态挂到段头去（不另读一遍；卡保存后状态跟着变） */
export function HeadBadge({ 段, children }: { 段: string; children: ReactNode }) {
  const [位, set位] = useState<Element | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    set位(document.querySelector(`[data-seg-head="${段}"]`));
  }, [段]);
  return 位 ? createPortal(children, 位) : null;
}

type 上次表 = Extract<开关改动, { ok: true }>["上次"];
const 上次Ctx = createContext<{ 表: 上次表; 要: (k: 开关键, 值: boolean) => void } | null>(null);

/** 开 = 这个身份看得到操作记录里的开关改动（服务端另判）；不开就一次也不读 */
export function SwitchLastProvider({ 开, children }: { 开: boolean; children: ReactNode }) {
  const [表, set表] = useState<上次表>({});
  const 见过 = useRef(new Map<开关键, boolean>());
  const 排着 = useRef(false);
  const 读过 = useRef(false);
  // 同一拍里很多开关一起挂上只读一次；之后某个开关的值变了（刚拨过）再读
  const 要 = useCallback((k: 开关键, 值: boolean) => {
    const 旧 = 见过.current.get(k);
    见过.current.set(k, 值);
    if ((读过.current && (旧 === undefined || 旧 === 值)) || 排着.current) return;
    排着.current = true;
    读过.current = true;
    queueMicrotask(() => {
      排着.current = false;
      读开关改动().then((r) => { if (r.ok && r.上次) set表(r.上次); }).catch(() => {});
    });
  }, []);
  const v = useMemo(() => (开 ? { 表, 要 } : null), [开, 表, 要]);
  return <上次Ctx.Provider value={v}>{children}</上次Ctx.Provider>;
}

/** 开关下那一行；没记录、比不出、看不到的人：什么也不写 */
export function LastLine({ k, 值 }: { k: 开关键; 值: boolean }) {
  const ctx = useContext(上次Ctx);
  const 要 = ctx?.要;
  useEffect(() => 要?.(k, 值), [要, k, 值]);
  const x = ctx?.表[k];
  if (!x || "比不出" in x) return null;
  return <p className="muted org-rule-say set-last" data-testid="set-last">上次：{x.谁} · {Number(fmtDateTime(x.at).slice(5, 7))} 月 {Number(fmtDateTime(x.at).slice(8, 10))} 日 {fmtDateTime(x.at).slice(11, 16)}</p>;
}

const 不订 = () => () => {};

/** 页顶返回：回进设置前那一页，没有来处回首页。是真链接，没存改动时照样被设置页拦下问一句 */
export function SettingsBack() {
  const 进前 = useSyncExternalStore(不订, 进设置前, () => "") || "/dashboard";
  // 从消息、首页点进来的写明回哪（UI-1229）
  const 来 = useBackFrom();
  const 明 = 来 && 是左栏页返回("/settings", 来.href) ? 来 : null;
  const href = 明?.href ?? 进前;
  return (
    <Link href={href} className="back-to-list" data-testid="set-back">
      <ArrowLeftOutlined aria-hidden />
      <span className="back-to-list-t">返回{明?.名}</span>
      <LinkPending />
    </Link>
  );
}

/**
 * 右侧实际渲哪些段：正常是 摆；有没存的改动时，之前渲过的段藏着不卸（开关「只看开关」、改搜索词不能把草稿丢掉）。
 */
export function useSegList<T extends { key: string }>(摆: T[], 全: T[], 有没存: boolean): { 段: T; 藏: boolean }[] {
  const 摆键 = 摆.map((x) => x.key);
  const [挂过, set挂过] = useState<string[]>(摆键);
  const 该 = 有没存 ? [...挂过, ...摆键.filter((k) => !挂过.includes(k))] : 摆键;
  if (该.join() !== 挂过.join()) set挂过(该);
  return [...摆.map((段) => ({ 段, 藏: false })), ...全.filter((x) => 该.includes(x.key) && !摆键.includes(x.key)).map((段) => ({ 段, 藏: true }))];
}
