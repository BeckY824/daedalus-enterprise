"use client";
/**
 * 对话里背调那一轮的三块（背调卡、按号码找人、挑公司），用到时才载入（首屏 JS 闸门）：
 * 对话跟着应用壳在每一页都在，背调卡连它引的一共约 19 KB，没有背调那一轮就不该先下。
 * 载入中、没载入成都写一句，不留空白；没载入成多半是断网或刚换版，刷新就好（这时还没开跑、没扣次数）。
 */
import dynamic from "next/dynamic";

const 载入中 = () => <p className="muted" role="status">正在打开背调…</p>;
const 没载入 = { default: () => <p className="muted" role="alert">背调没打开，刷新页面再试</p> };

export const ResearchRun = dynamic(() => import("@/components/research/ResearchRun").catch(() => 没载入), { ssr: false, loading: 载入中 });
export const ResearchPick = dynamic(() => import("@/components/research/ResearchRun").then((m) => ({ default: m.ResearchPick })).catch(() => 没载入), { ssr: false, loading: 载入中 });
export const ResearchPerson = dynamic(() => import("@/components/research/ResearchPerson").catch(() => 没载入), { ssr: false, loading: 载入中 });
