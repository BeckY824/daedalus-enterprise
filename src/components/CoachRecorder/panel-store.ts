"use client";
/**
 * 录音面板挂在哪（T-0905）：面板不跟着「发起点评」钮 / 草稿条活，挂在应用壳上（(app)/layout.tsx）。
 * 原来面板画在那颗钮里：项目一进公海 能发 变 false、钮不画了，面板连同「另存这段录音」一起被卸掉；项目换了，同一颗钮把新项目的名字和编号递给开着的面板。
 *   - 打开那一刻的项目、账号记死，页面之后换成哪个项目都不改它；
 *   - 页面上还有没有这个项目的入口由 useRecEntry 报：没有了就不许再开新的一段；
 *   - 有没存、没传完的录音（面板用 报留着 说）就一直留着，到人自己关；手上没东西的，入口没了、离开这一页时照旧收起；
 *   - 录着离开这一页（路径变了、这个项目的入口也没了）照旧当作松手存下；只是刷新不停录。
 *   - 刚报出来的错（比如点开始时项目刚进公海、被拒）也算手上有东西：面板留着让人看见原因；
 * 画面板的在 panel-host.tsx；这里是两头都用的状态：打开的人（钮、草稿条）和面板只引这一份。
 * 面板组件由打开的人递进来，应用壳不为它多背代码。换了登录人、离开应用壳就收掉，不留给下一个人。
 */
import { useEffect, useRef, useSyncExternalStore, type ComponentType } from "react";
import type { 录音给界面 } from "@/lib/enterprise/recording/rec-db";

export type 录音面板参 = {
  projectId: string; 项目名: string; 续?: 录音给界面 | null; 关: () => void; 改传文件?: () => void;
  /** 当前登录的人：本机暂存的键里带它（没有就不暂存） */
  账号?: string;
  /** 页面上已经没有这个项目的录音入口：不能再开始新的一段 */
  换了项目?: boolean;
  /** 人已经离开打开面板的那一页：还在录就当作松手 */
  该停?: boolean;
  /** 手上有没有没处理完的录音、刚报出来的错 */
  报留着?: (有: boolean) => void;
};
type 开着的 = Omit<录音面板参, "关" | "换了项目" | "该停" | "报留着"> & { 面板: ComponentType<录音面板参>; 关?: () => void };
export type 现状 = { 开: (开着的 & { 号: number }) | null; 入口: readonly { projectId: string }[] };

const 空的: 现状 = { 开: null, 入口: [] };
let 现 = 空的;
let 号 = 0;
const 听们 = new Set<() => void>();
export const 改 = (x: Partial<现状>) => { 现 = { ...现, ...x }; for (const f of 听们) f(); };
const 订 = (f: () => void) => { 听们.add(f); return () => { 听们.delete(f); }; };

export const 开录音面板 = (x: 开着的) => 改({ 开: { ...x, 号: ++号 } });
export const 关掉 = (哪个: number) => {
  const 开 = 现.开;
  if (开?.号 !== 哪个) return;
  改({ 开: null });
  开.关?.();
};

export const useRecPanelState = () => useSyncExternalStore(订, () => 现, () => 空的);
/** 应用壳卸掉时收起，不带给下一个登录的人 */
export const 清面板 = () => { if (现.开) 改({ 开: null }); };

/** 「发起点评」钮、草稿条报：页面上有这个项目的录音入口（null = 现在没有） */
export function useRecEntry(projectId: string | null) {
  useEffect(() => {
    if (!projectId) return;
    const 我 = { projectId };
    改({ 入口: [...现.入口, 我] });
    return () => 改({ 入口: 现.入口.filter((x) => x !== 我) });
  }, [projectId]);
}

/** 面板用：手上有没有没处理完的录音报给壳；人已经离开那一页、还在录就收 */
export function useRecPanelKeep({ 留着, 报留着, 停, 收 }: { 留着: boolean; 报留着?: (有: boolean) => void; 停: boolean; 收: () => void }) {
  const 收钩 = useRef(收);
  useEffect(() => { 收钩.current = 收; });
  useEffect(() => { 报留着?.(留着); }, [留着, 报留着]);
  useEffect(() => { if (停) 收钩.current(); }, [停]);
}
