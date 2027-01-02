"use client";
/**
 * 首页提醒摘要条（T-1092）：提醒 ≥ 2 段话时收成一行「提醒 N 项 · …」+「查看全部」，点开原来每一条原样列、去处不变；只有 1 段不出条。
 * 结构固定不换树（只切 hidden），里面的「已放弃」结果句、剩余时间定时器不因收放丢掉。里面的同类汇总（HomeTodoGroup / 放弃条 / 待复核）见到 摘要中 就平铺，不套第二层。
 * 状态胶囊（自动分配、接收状态、回收暂停）不是待办，留在外面
 */
import { 摘要中 } from "@/components/home-summary-context";
import { useEffect, useState, type ReactNode } from "react";
import { SchemeAct, SchemeChip } from "@/components/SchemeC";


/** 原样 = 不收、不套外层（「待办 N」抽屉按直接子元素数行） */
export default function HomeSummary({ 话们 = [], 原样, children }: { 话们?: readonly string[]; 原样?: boolean; children: ReactNode }) {
  const 出条 = 话们.length >= 2;
  const [展, set展] = useState(false);
  // 从提醒点进来（#verify-inbox）：直接摊开再滚过去（收着时里面那块自己滚不到）
  useEffect(() => {
    if (window.location.hash !== "#verify-inbox") return;
    queueMicrotask(() => {
      set展(true);
      requestAnimationFrame(() => document.getElementById("verify-inbox")?.scrollIntoView({ block: "center" }));
    });
  }, []);
  // 抽屉「今天」里点了只在这条上能办的那一行（TodayRows）：摊开
  useEffect(() => {
    const 摊 = () => set展(true);
    window.addEventListener("home-remind-open", 摊);
    return () => window.removeEventListener("home-remind-open", 摊);
  }, []);
  if (原样) return <>{children}</>;
  const 话 = 话们.join(" · ");
  return (
    <>
      {出条 && (
        <div className="sc-bar home-todo-sum home-remind-sum" role="status" data-testid="home-remind-sum">
          <SchemeChip kind="warn">提醒</SchemeChip>
          <span className="sc-bar-text">{话}</span>
          <span className="sc-bar-act"><SchemeAct onClick={() => set展((v) => !v)} testid="home-remind-toggle">{展 ? "收起" : "查看全部"}</SchemeAct></span>
        </div>
      )}
      <div className="home-remind-panel" hidden={出条 && !展}>
        <摘要中.Provider value={出条}>{children}</摘要中.Provider>
      </div>
    </>
  );
}
