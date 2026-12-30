"use client";
/** 业务线下拉的「别线置灰」要的锁（1212A-70）：取一次、整页共用；没取到 / 失败 = null（不灰，服务端照拦） */
import { useEffect, useState } from "react";
import { 线锁说明 } from "@/lib/enterprise/assign-line";
import { 留自己名下话 } from "@/lib/enterprise/owner-same-line-core";
import { useAutoAssignOff } from "@/lib/auto-assign-client";
import { 取我的线锁 } from "@/app/(app)/customers/form-data-action";

type 线 = "内贸" | "外贸";
type 锁 = { 线: 线; 市场: boolean } | null;
let 缓存: Promise<锁> | null = null;

/** 原样的锁（含是不是市场成员） */
export function useRawLineLock(要: boolean): 锁 {
  const [锁, set锁] = useState<锁>(null);
  useEffect(() => {
    if (!要) return;
    let 作废 = false;
    缓存 ??= 取我的线锁().catch(() => { 缓存 = null; return null; });
    void 缓存.then((x) => { if (!作废) set锁(x?.线 === "内贸" || x?.线 === "外贸" ? x : null); });
    return () => { 作废 = true; };
  }, [要]);
  return 锁;
}

/** 改业务线用：受线管的人一律锁在自己的线 */
export function useLineLock(要 = true): 线 | null {
  return useRawLineLock(要)?.线 ?? null;
}

/**
 * 新建用：回一个函数，按这次选的分配方式给「锁哪条线 + 灰字」。市场成员（E-1535）选了自动分配（1）、指定分配（0）或还没选 = 不锁；
 * 选了会留在自己名下的（暂不分配等）才锁。指定给自己不在这里拦（负责人下拉跟着业务线筛，先锁就选不到那条线的人），服务端拒。
 */
export function useCreateLineLock(要 = true): (分配方式: number | null | undefined) => { 锁: 线 | null; 话: string | null; 市场: boolean } {
  const x = useRawLineLock(要);
  const 自动关 = useAutoAssignOff();
  return (方式) => 新建线锁of(x, 方式, 自动关);
}

/** useCreateLineLock 的纯判定；自动关 = 公司没开自动分配，灰字不提它（T-0820） */
export function 新建线锁of(x: 锁, 方式: number | null | undefined, 自动关: boolean): { 锁: 线 | null; 话: string | null; 市场: boolean } {
  if (!x) return { 锁: null, 话: null, 市场: false };
  if (!x.市场) return { 锁: x.线, 话: 线锁说明(x.线), 市场: false };
  const 留 = 方式 !== undefined && 方式 !== null && 方式 !== 0 && 方式 !== 1;
  return 留 ? { 锁: x.线, 话: 留自己名下话(x.线 === "内贸" ? "外贸" : "内贸", 自动关), 市场: true } : { 锁: null, 话: null, 市场: true };
}
