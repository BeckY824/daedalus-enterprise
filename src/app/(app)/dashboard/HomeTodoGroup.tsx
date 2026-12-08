"use client";
/**
 * 首页顶部「同类待办」组（方案 C，12-08 审后必改）：待分配新线索 / 待回复主题 / 待回复客户（H-新12 / 13 / 14）同时有 ≥ 2 种时，
 * 顶上最多占一行汇总「N 项待办 · 待分配新线索 3 条 · …」+「查看并处理 (N) ▾」，点开才逐条列（每条还是各自那条白条，动作照旧）；
 * 只有 1 种照原样单行条；一种都没有不画。放在标题行「待办 N」浮层里时（汇总 = false）每条原样列，不再套汇总（浮层本身就是收起）。
 */
import { useState } from "react";
import { SchemeAct, SchemeChip } from "@/components/SchemeC";
import type { 待分配数 } from "@/lib/enterprise/await-assign-core";
import { 待分配筛名 } from "@/lib/enterprise/await-assign-core";
import AwaitAssignTodo from "../leads/AwaitAssignTodo";
import CoachTopicTodo, { type 待回复主题数 } from "./CoachTopicTodo";
import ReplyDueTodo from "./ReplyDueTodo";
import type { 待回复客户数 } from "@/lib/enterprise/reply-notice";

export default function HomeTodoGroup({ 待分配, 待回复主题, 待回复客户, 汇总 = true }: { 待分配: 待分配数 | null | undefined; 待回复主题: 待回复主题数 | null | undefined; 待回复客户: 待回复客户数 | null | undefined; 汇总?: boolean }) {
  const [展, set展] = useState(false);
  // 和三个组件各自「不画」的条件一致
  const 话们: string[] = [];
  if (待分配?.条数) 话们.push(`${待分配筛名} ${待分配.条数} 条`);
  if (待回复主题?.条数 && 待回复主题.最早) 话们.push(`待回复主题 ${待回复主题.条数} 条`);
  if (待回复客户?.条数 && 待回复客户.最早) 话们.push(`待回复客户 ${待回复客户.条数} 条`);
  const 条们 = (
    <>
      <AwaitAssignTodo 数据={待分配} />
      <CoachTopicTodo 数据={待回复主题} />
      <ReplyDueTodo 数据={待回复客户} />
    </>
  );
  if (!汇总 || 话们.length <= 1) return 条们;
  return (
    <div className="home-todo-grp" data-testid="home-todo-grp">
      <div className="sc-bar home-todo-sum" role="status" data-testid="home-todo-sum">
        <SchemeChip kind="warn">待办</SchemeChip>
        <span className="sc-bar-text" title={话们.join(" · ")}>{话们.join(" · ")}</span>
        <span className="sc-bar-act"><SchemeAct onClick={() => set展((v) => !v)} testid="home-todo-toggle">查看并处理 ({话们.length}) {展 ? "▴" : "▾"}</SchemeAct></span>
      </div>
      {/* 收起时仍挂着（hidden），ReplyDueTodo 的剩余时间定时器不因展开 / 收起重起；各条没数据时自己画空 */}
      <div className="home-todo-panel" hidden={!展}>{条们}</div>
    </div>
  );
}
