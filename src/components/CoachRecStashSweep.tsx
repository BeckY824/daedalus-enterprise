"use client";
/**
 * 录音暂存的开机清理（F-071 补）：挂在登录后的外壳里，每次打开页面最多跑一次，浏览器空闲时才动手，失败静默、不挡首屏。
 * 本机没有暂存时不发任何请求。规则见 chunk-store.ts 清到期暂存：别的账号存入时刻早于「草稿保留天 + 1 天」的片直接清，
 * 自己账号的片（到没到期都一样）先问服务端，只有明确答「不在上传中」才清。退出登录不清暂存。
 * 电脑外壳和小屏外壳都挂这一个组件，模块级「本页已跑」保证一次打开页面只跑一次；清理代码（stash-sweep / chunk-store）
 * 在浏览器空闲时才动态引入，不进首屏包。
 */
import { useEffect } from "react";
import { 草稿保留天 } from "@/lib/enterprise/recording/rec";
import { 忙原因数 } from "@/lib/swap-guard";

let 本页已跑 = false;

export default function CoachRecStashSweep({ 账号, 留旧 }: { 账号: string; 留旧?: boolean }) {
  useEffect(() => {
    if (本页已跑 || !账号) return;
    本页已跑 = true;
    const 动手 = () => {
      void import("@/components/CoachRecorder/stash-sweep").then(({ 开机清暂存 }) => 开机清暂存({
        账号, 留旧, 现在: Date.now(), 保留毫秒: 草稿保留天 * 24 * 60 * 60 * 1000,
        在录: () => 忙原因数("录音") + 忙原因数("录音上传") > 0,
      })).catch(() => {});
    };
    const w = window as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number };
    if (w.requestIdleCallback) w.requestIdleCallback(动手, { timeout: 10_000 });
    else setTimeout(动手, 3_000);
  }, [账号, 留旧]);
  return null;
}
