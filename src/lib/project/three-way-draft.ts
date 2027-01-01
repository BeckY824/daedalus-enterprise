"use client";
/**
 * 设置卡里「节点 / 人 → 值」那种表的草稿（T-1581）：页面刷新带来别人的改动时逐格跟，自己动过的格留着。
 * 「看到的」是动手改那格时页面上的值，不跟着刷新走：跟了，下次保存就会悄悄盖掉别人在同一格的改动
 */
import { useState } from "react";
import { 同格, 同表, 键们 } from "@/lib/three-way";
import type { 规则表 } from "@/lib/project/org-rules-merge";

type 表<V> = Record<string, V>;
type 态<V> = { 串: string; 新: 表<V>; 看: 表<V>; 我: 表<V> };

const 逐格 = <V,>(态: { 看: 表<V>; 我: 表<V> }, 新: 表<V>, 留我: (k: string) => boolean, 留看: boolean) => {
  const 看: 表<V> = {}, 我: 表<V> = {};
  for (const k of 键们(态.看, 态.我, 新)) {
    const 留 = 留我(k) && !同格(态.我[k], 新[k]);
    const 我值 = 留 ? 态.我[k] : 新[k], 看值 = 留 && 留看 ? 态.看[k] : 新[k];
    if (我值 !== undefined) 我[k] = 我值;
    if (看值 !== undefined) 看[k] = 看值;
  }
  return { 看, 我 };
};

export function useCellDraft<V>(页面: 表<V>) {
  const 串 = JSON.stringify(页面);
  const [存的态, set态] = useState<态<V>>({ 串, 新: 页面, 看: 页面, 我: 页面 });
  let 态 = 存的态;
  if (态.串 !== 串) {
    const 前 = 态;
    态 = { 串, 新: 页面, ...逐格(前, 页面, (k) => !同格(前.我[k], 前.看[k]), true) };
    set态(态);
  }
  return {
    值: 态.我,
    看到的: 态.看,
    改了: !同表(态.我, 态.新),
    改: (f: (我: 表<V>) => 表<V>) => set态((t) => ({ ...t, 我: f(t.我) })),
    弃: () => set态((t) => ({ ...t, 看: t.新, 我: t.新 })),
    /** 存成了：换成服务端合出来的那份（没回就用交出去的）；存的途中又改的格留着 */
    存成: (交: 表<V>, 合出来?: 表<V>) => set态((t) => {
      const 新 = 合出来 ?? 交;
      return { ...t, 新, ...逐格(t, 新, (k) => !同格(t.我[k], 交[k]), false) };
    }),
  };
}

/** 改组织规则 交了「看到的」会回合出来的几张表 */
export const 回表 = (r: unknown): 规则表 | undefined => (r && typeof r === "object" && "表" in r ? (r as { 表?: 规则表 }).表 : undefined);
