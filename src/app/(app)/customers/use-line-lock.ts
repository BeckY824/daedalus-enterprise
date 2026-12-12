"use client";
/** 业务线下拉的「别线置灰」要的锁（1212A-70）：取一次、整页共用；没取到 / 失败 = null（不灰，服务端照拦） */
import { useEffect, useState } from "react";
import { 取我的线锁 } from "./form-data-action";

type 锁 = "内贸" | "外贸" | null;
let 缓存: Promise<锁> | null = null;

export function useLineLock(要 = true): 锁 {
  const [锁, set锁] = useState<锁>(null);
  useEffect(() => {
    if (!要) return;
    let 作废 = false;
    缓存 ??= 取我的线锁().catch(() => { 缓存 = null; return null; });
    void 缓存.then((x) => { if (!作废) set锁(x === "内贸" || x === "外贸" ? x : null); });
    return () => { 作废 = true; };
  }, [要]);
  return 锁;
}
