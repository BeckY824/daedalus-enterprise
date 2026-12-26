"use client";
/** 清单行（待办、跟进计划、项目下一步、消息长一个样）：左圆圈（能完成）或图标（只能看），中间标题加粗、下一行「客户 · 方式」，右边时间，只有逾期的时间是红字 */
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Tooltip } from "antd";
import { LinkPending } from "@/components/NavProgress";

export default function TaskRow({ 标题, 客户, 方式, 时间, 逾期, 完成, 存着, 图标, 错, 动作, state, testid }: {
  标题: ReactNode;
  /** 淡 = 和上一行同一位，名字写淡、链接照给 */
  客户?: { href: string; 名: string; 点?: () => void; 淡?: boolean };
  方式?: ReactNode;
  /** 短 = 行上写的；全 = 悬停看的完整时间 */
  时间?: { 短: ReactNode; 全?: string } | null;
  逾期?: boolean;
  /** 给了就画完成圆圈（防连点、撤销用 use完成） */
  完成?: () => void;
  存着?: boolean;
  /** 只能看的图标；不给 完成 也不给 图标 = 左边不占位（切换视图中） */
  图标?: ReactNode;
  错?: string;
  /** 行内动作（改、删……）：摆在时间左边；电脑悬停或键盘聚焦才出，手机常显一个「…」。里面放 button 即可，危险的加 data-danger */
  动作?: ReactNode;
  state?: string;
  testid?: string;
}) {
  const 字 = typeof 标题 === "string" ? 标题 : undefined;
  const [开, set开] = useState(false);
  return (
    <li className="kit-row" data-testid={testid} data-state={state || undefined} data-over={逾期 || undefined}>
      {完成 ? (
        <Tooltip title="标完成">
          <button type="button" className="kit-row-done" aria-label={字 ? `标完成：${字}` : "标完成"} disabled={存着} onClick={完成}>
            <span className="kit-row-ck" aria-hidden="true"><svg viewBox="0 0 16 16" width="12" height="12"><path d="M3 8.5l3.2 3.2L13 5" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" /></svg></span>
          </button>
        </Tooltip>
      ) : 图标 ? (
        <span className="kit-row-ic">{图标}</span>
      ) : null}
      <div className="kit-row-main">
        <span className="kit-row-top">
          <Tooltip title={字} mouseEnterDelay={0.6}><span className="kit-row-title">{标题}</span></Tooltip>
          {动作 && (
            <span className="kit-row-act" data-open={开 || undefined}>
              <button type="button" className="kit-row-more" aria-label={字 ? `更多操作：${字}` : "更多操作"} aria-expanded={开} onClick={() => set开((v) => !v)}>…</button>
              <span className="kit-row-acts">{动作}</span>
            </span>
          )}
          {时间 && <time className="kit-row-when" title={时间.全}>{时间.短}</time>}
        </span>
        {(客户 || 方式) && (
          <span className="kit-row-meta">
            {客户 && <Link href={客户.href} onClick={客户.点} className={客户.淡 ? "kit-row-same" : undefined}>{客户.名}<LinkPending /></Link>}
            {客户 && 方式 ? " · " : null}
            {方式}
          </span>
        )}
        {错 && <span role="alert" className="cd-task-err">{错}</span>}
      </div>
    </li>
  );
}

/** 一组清单行的外层 */
export function TaskList({ children, label }: { children: ReactNode; label?: string }) {
  return <ul className="kit-rows" aria-label={label}>{children}</ul>;
}

/** 清单里的分组标题（逾期 / 今天 / 以后） */
export function GroupTitle({ children }: { children: ReactNode }) {
  return <h3 className="kit-group">{children}</h3>;
}
