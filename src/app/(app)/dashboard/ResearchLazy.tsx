"use client";
/**
 * 对话里背调那一轮的三块（背调卡、按号码找人、挑公司），用到时才载入（首屏 JS 闸门）：
 * 对话跟着应用壳在每一页都在，背调卡连它引的一共约 19 KB，没有背调那一轮就不该先下。
 * 载入中、没载入成都写一句，不留空白；没载入成多半是断网或刚换版（这时还没开跑、没扣次数）。
 * 重试 = 换一个新的 dynamic：旧的会一直记着那次失败（和 LazyChat 同理）。
 */
import { useState, type ComponentType, type ReactElement } from "react";
import dynamic from "next/dynamic";

const 载入中 = () => <p className="muted" role="status">正在打开背调…</p>;
type 带重试<P> = ComponentType<P & { 重试?: () => void }>;
const 没载入 = { default: (({ 重试 }: { 重试?: () => void }) => (
  <p className="muted" role="alert">背调没打开，重试还不行就刷新页面 <button type="button" className="cli-link" onClick={重试}>重试</button></p>
)) as () => ReactElement };

function 可重试<P extends object>(造: () => ComponentType<P>) {
  let 块 = 造() as 带重试<P>; // 载入成了各轮共用这一个，不逐轮闪「正在打开」
  return function ResearchBlock(p: P) {
    const [当前, set当前] = useState(() => 块);
    const 重试 = () => { 块 = 造() as 带重试<P>; set当前(() => 块); };
    return <当前 {...p} 重试={重试} />;
  };
}

export const ResearchRun = 可重试(() => dynamic(() => import("@/components/research/ResearchRun").catch(() => 没载入), { ssr: false, loading: 载入中 }));
export const ResearchPick = 可重试(() => dynamic(() => import("@/components/research/ResearchRun").then((m) => ({ default: m.ResearchPick })).catch(() => 没载入), { ssr: false, loading: 载入中 }));
export const ResearchPerson = 可重试(() => dynamic(() => import("@/components/research/ResearchPerson").catch(() => 没载入), { ssr: false, loading: 载入中 }));
