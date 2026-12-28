"use client";

/**
 * 建档向导最新的稿（查号等了服务端回来后要按它拼，不能用发起时的旧稿）；
 * 刷新前 / 旧页面提交时再落一次（同 FormDraft）：带回来没再改的稿也算这一页存过的（T-1024）。草稿已经清掉的不补存
 */
import { useEffect, useRef, useState, type RefObject } from "react";
import { 存草稿, 读草稿, 读一份 } from "@/lib/form-draft";
import { 刷新前事件 } from "@/lib/stale-deploy";
import { 造把手, type 把手 } from "./quick-handle";

/** 附件数 = 首条沟通挑着几个附件：文件进不了草稿，只记个数，带回时说要重新选 */
export function useWizardDraftRef<T>(d: T, 全名: string, 附件数: number, 办完?: boolean): { dRef: RefObject<T>; 带回附件: number; 把: 把手; 读稿: () => T } {
  const dRef = useRef(d);
  const [把] = useState(() => 造把手(全名));
  const 数 = useRef(附件数);
  const [带回附件] = useState(() => 读一份(全名)?.附件 ?? 0);
  useEffect(() => { dRef.current = d; });
  // 改格子那边存稿不带个数：这里跟着补上；附件删光了也记回 0
  useEffect(() => {
    // 市场领取 / 重复咨询办完那一下草稿是另存的（只留没记的），这里不拿整张表单盖回去
    if (办完 || 把.封了() || !附件数 && !数.current) return;
    数.current = 附件数;
    if (读草稿(全名)) 存草稿(全名, { 稿: d }, { 附件: 附件数 });
  }, [d, 附件数, 全名, 办完, 把]);
  useEffect(() => {
    const 落 = () => { if (!把.封了() && 读草稿(全名)) 存草稿(全名, { 稿: dRef.current }, { 附件: 数.current }); };
    window.addEventListener(刷新前事件, 落);
    return () => window.removeEventListener(刷新前事件, 落);
  }, [全名, 把]);
  /** 等完服务端读稿走这里：各格挂着的字先交清，读到的就是屏幕上这一版 */
  const 读稿 = () => { 把.交清(); return dRef.current; };
  return { dRef, 带回附件, 把, 读稿 };
}
