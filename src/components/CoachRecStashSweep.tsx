"use client";
/**
 * 录音暂存的开机清理（F-071 补）：挂在登录后的外壳里，每次打开页面最多跑一次，浏览器空闲时才动手，失败静默、不挡首屏。
 * 本机没有暂存时不发任何请求。规则见 chunk-store.ts 清到期暂存：存入时刻早于「草稿保留天 + 1 天」的片一律清（不论哪个账号），
 * 没到期的只清自己账号、服务端明确不在上传中的。退出登录不清暂存。
 */
import { useEffect } from "react";
import { 草稿保留天 } from "@/lib/enterprise/coach-rec";
import { 开机清暂存 } from "@/components/CoachRecorder/stash-sweep";
import { 忙原因数 } from "@/lib/swap-guard";

let 本页已跑 = false;

export default function CoachRecStashSweep({ 账号 }: { 账号: string }) {
  useEffect(() => {
    if (本页已跑 || !账号) return;
    本页已跑 = true;
    const 动手 = () => {
      void 开机清暂存({
        账号, 现在: Date.now(), 保留毫秒: 草稿保留天 * 24 * 60 * 60 * 1000,
        在录: () => 忙原因数("录音") + 忙原因数("录音上传") > 0,
      }).catch(() => {});
    };
    const w = window as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number };
    if (w.requestIdleCallback) w.requestIdleCallback(动手, { timeout: 10_000 });
    else setTimeout(动手, 3_000);
  }, [账号]);
  return null;
}
