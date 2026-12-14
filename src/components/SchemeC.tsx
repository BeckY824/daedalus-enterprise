"use client";

import type { ReactNode } from "react";
import { Tooltip } from "antd";
import { InfoCircleOutlined, LockOutlined } from "@ant-design/icons";

/**
 * 方案 C 共用件（ui-1207，用户 12-07 定稿）：提示条、状态胶囊、浅色磨砂浮层。样式在 globals.css「方案 C」一节。
 * 列表筛选条胶囊复用 SchemeChip；所有悬停说明走 InfoTip（ⓘ），不再用黑底 Tooltip。
 */
export type SchemeKind = "info" | "warn" | "err" | "ok" | "idle";

/** 语义圆点 + 2–4 字标签 */
export function SchemeChip({ kind = "info", children, testid, plain }: { kind?: SchemeKind; children: ReactNode; testid?: string; plain?: boolean }) {
  return <span className="sc-chip" data-kind={kind} data-testid={testid} {...(plain ? { "data-plain": "" } : {})}>{children}</span>;
}

/** 单行悬浮细条：[胶囊] 主文字 · 次级说明 …… 右侧无边框按钮 / 链接。role 默认 status，报错传 alert */
export function SchemeBar({ kind = "info", label, children, sub, actions, role = "status", testid }: {
  kind?: SchemeKind; label: string; children: ReactNode; sub?: ReactNode; actions?: ReactNode; role?: "status" | "alert"; testid?: string;
}) {
  return (
    <div className="sc-bar" role={role} data-testid={testid} data-kind={kind}>
      <SchemeChip kind={kind}>{label}</SchemeChip>
      <span className="sc-bar-text">{children}{sub ? <span className="sc-bar-sub">{sub}</span> : null}</span>
      {actions ? <span className="sc-bar-act">{actions}</span> : null}
    </div>
  );
}

/** 无边框浅雾灰按钮（条右侧） */
export function SchemeAct({ children, onClick, disabled, testid, ariaLabel }: { children: ReactNode; onClick?: () => void; disabled?: boolean; testid?: string; ariaLabel?: string }) {
  return <button type="button" className="sc-act" onClick={onClick} disabled={disabled} data-testid={testid} aria-label={ariaLabel}>{children}</button>;
}

/** ⓘ：悬停 / 聚焦 / 点击出浅色磨砂浮层，aria-label 带上说明文字（读屏、测试都读得到） */
export function InfoTip({ text, label = "说明", testid, placement = "top", 最宽 = 360, suppressHydrationWarning }: { text: ReactNode; label?: string; testid?: string; /** 浮层朝哪边出（靠右边缘的 ⓘ 用 topRight：浮层右缘对齐 ⓘ，不贴视口边） */ placement?: "top" | "topRight" | "topLeft"; /** 浮层最宽多少 px，超了折行 */ 最宽?: number; /** 说明里带随时间变的字（「还剩 X 分」）时传：服务端与浏览器渲染的 aria-label 可能差一分钟 */ suppressHydrationWarning?: boolean }) {
  const 读屏 = typeof text === "string" ? `${label}：${text}` : label;
  return (
    <Tooltip title={text} trigger={["hover", "focus", "click"]} placement={placement} styles={{ root: { maxWidth: 最宽 } }}>
      <button type="button" className="sc-info" aria-label={读屏} data-testid={testid} suppressHydrationWarning={suppressHydrationWarning}><InfoCircleOutlined aria-hidden /></button>
    </Tooltip>
  );
}

/** 常态状态条：贴内容宽的白色柔影胶囊；tone：brand（轮到自己 / 优先）/ ok / idle（排队中）。说明收进 info */
export function SchemeStatus({ tone = "brand", children, extra, info, testid }: {
  tone?: "brand" | "ok" | "idle" | "warn" | "err"; children: ReactNode; extra?: ReactNode; info?: ReactNode; testid?: string;
}) {
  return (
    <div className="sc-status" data-tone={tone} data-testid={testid} role="status">
      <span className="sc-status-text">{children}</span>
      {extra}
      {info ? <InfoTip text={info} /> : null}
    </div>
  );
}

/** 只读胶囊：🔒 仅查看 · 某某负责 ⓘ（锁用线性锁图标），长说明收进浮层 */
export function ReadonlyPill({ children, info, testid }: { children: ReactNode; info?: ReactNode; testid?: string }) {
  return (
    <span className="sc-ro" data-testid={testid}>
      <LockOutlined aria-hidden />
      <span className="sc-ro-text">{children}</span>
      {info ? <InfoTip text={info} /> : null}
    </span>
  );
}
