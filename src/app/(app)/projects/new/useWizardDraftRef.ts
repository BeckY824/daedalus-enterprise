"use client";

/**
 * 建档向导最新的稿（查号等了服务端回来后要按它拼，不能用发起时的旧稿）；
 * 刷新前 / 旧页面提交时再落一次（同 FormDraft）：带回来没再改的稿也算这一页存过的（T-1024）。草稿已经清掉的不补存
 */
import { useEffect, useRef, type RefObject } from "react";
import { 存草稿, 读草稿 } from "@/lib/form-draft";
import { 刷新前事件 } from "@/lib/stale-deploy";

export function useWizardDraftRef<T>(d: T, 全名: string): RefObject<T> {
  const dRef = useRef(d);
  useEffect(() => { dRef.current = d; });
  useEffect(() => {
    const 落 = () => { if (读草稿(全名)) 存草稿(全名, { 稿: dRef.current }); };
    window.addEventListener(刷新前事件, 落);
    return () => window.removeEventListener(刷新前事件, 落);
  }, [全名]);
  return dRef;
}
