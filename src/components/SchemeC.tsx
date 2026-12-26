"use client";

import { useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { Tooltip } from "antd";
import { InfoCircleOutlined, LockOutlined } from "@/components/icons";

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
export function SchemeAct({ children, onClick, disabled, testid, ariaLabel, 次 = false }: { children: ReactNode; onClick?: () => void; disabled?: boolean; testid?: string; ariaLabel?: string; /** 次要动作：次文字色（主动作是主色字） */ 次?: boolean }) {
  return <button type="button" className={次 ? "sc-act sc-act-sub" : "sc-act"} onClick={onClick} disabled={disabled} data-testid={testid} aria-label={ariaLabel}>{children}</button>;
}

/** ⓘ：悬停 / 聚焦 / 手指点一下出浅色磨砂浮层，aria-label 带上说明文字（读屏、测试都读得到）。
 *  trigger 不写 "click"：手指一下先聚焦打开、紧接着的 click 又关掉；只写 hover + focus 时 antd 自己按 touchstart 开合 */
export function InfoTip({ text, label = "说明", testid, placement = "top", 最宽 = 360, suppressHydrationWarning }: { text: ReactNode; label?: string; testid?: string; /** 浮层朝哪边出（靠右边缘的 ⓘ 用 topRight：浮层右缘对齐 ⓘ，不贴视口边） */ placement?: "top" | "topRight" | "topLeft"; /** 浮层最宽多少 px，超了折行 */ 最宽?: number; /** 说明里带随时间变的字（「还剩 X 分」）时传：服务端与浏览器渲染的 aria-label 可能差一分钟 */ suppressHydrationWarning?: boolean }) {
  const 读屏 = typeof text === "string" ? `${label}：${text}` : label;
  return (
    <Tooltip title={text} trigger={["hover", "focus"]} placement={placement} styles={{ root: { maxWidth: 最宽 } }}>
      <button type="button" className="sc-info" aria-label={读屏} data-testid={testid} suppressHydrationWarning={suppressHydrationWarning}><InfoCircleOutlined aria-hidden /></button>
    </Tooltip>
  );
}

/**
 * 灰按钮说明（T-0456，UI 最终版 2-四-3c）：按钮因为权限 / 状态 / 缺必填 / 没选中而灰时，一句「为什么不能点 + 怎样才能点」。
 * 灰按钮自己收不到悬停、点击和焦点，由外面这层 span 接：鼠标悬停、键盘 Tab 到、触屏点一下都弹浅色浮层；触屏再点别处收起。
 *   - why 空 = 按钮能点（或只是正在提交、加载中）：什么都不弹、不占 Tab；外壳一直在，按钮不会因为由灰变亮而重挂
 *   - why 必须来自真正让它变灰的那个条件；能不能点照旧由按钮自己的 disabled 管，这里不管
 *   - 点灰按钮不往外冒（列表行、卡片不会跟着点开）；要记「点了灰按钮」的传 on点灰
 */
export function WhyOff({ why, children, on点灰, className, testid, placement = "top" }: {
  why: string | null | undefined | false; children: ReactNode; on点灰?: () => void; className?: string; testid?: string; placement?: "top" | "topRight" | "topLeft";
}) {
  const 灰 = !!why;
  const [开, set开] = useState(false);
  if (开 && !灰) set开(false); // 能点了就收掉，免得存完又变灰时自己弹一次
  const 壳 = useRef<HTMLSpanElement>(null);
  /** 弹层（Popover / Modal）写在壳里时画在页面别处，事件照组件树冒到壳上：不在壳 DOM 里的一律不算点了壳 */
  const 在壳里 = (t: EventTarget | null) => !!壳.current?.contains(t as Node);
  /** 手指点开的：手指抬起浏览器会报「移开了」，不跟着收，等点别处或失焦 */
  const 触 = useRef(false);
  /** 鼠标真在壳上：用原生进出事件（按 DOM 算），React 的进出会把壳里弹层的也算上 */
  const 悬 = useRef(false);
  useEffect(() => {
    const el = 壳.current;
    if (!el) return;
    const 进 = () => { 悬.current = true; }, 出 = () => { 悬.current = false; };
    el.addEventListener("pointerenter", 进);
    el.addEventListener("pointerleave", 出);
    return () => { el.removeEventListener("pointerenter", 进); el.removeEventListener("pointerleave", 出); };
  }, []);
  useEffect(() => {
    if (!开) return;
    const 点别处 = (e: PointerEvent) => { if (!在壳里(e.target)) { 触.current = false; set开(false); } };
    document.addEventListener("pointerdown", 点别处, true);
    return () => document.removeEventListener("pointerdown", 点别处, true);
  }, [开]);
  return (
    <Tooltip title={why || null} open={开 && 灰} trigger={["hover", "focus"]} placement={placement} onOpenChange={(v) => {
      if (v && !悬.current && !在壳里(document.activeElement)) return; // 悬停、焦点落在壳里的弹层上，不是壳自己
      if (v || !触.current) set开(v);
    }}>
      <span
        ref={壳}
        className={className ? `why-off ${className}` : "why-off"}
        data-testid={testid}
        data-off={灰 ? "" : undefined}
        role={灰 ? "group" : undefined}
        aria-label={灰 ? "为什么点不了" : undefined}
        aria-description={why || undefined}
        tabIndex={灰 ? 0 : undefined}
        onKeyDown={灰 ? (e) => {
          if (e.target !== e.currentTarget) return; // 只认焦点在壳自己身上：弹层里的输入框、按钮照常收键
          // 回车 / 空格 = 看说明，不往外冒（外面那一行不跟着打开）；Tab、Esc 照常
          if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); set开(true); }
        } : undefined}
        onPointerDown={(e) => { if (在壳里(e.target)) 触.current = e.pointerType === "touch"; }}
        onBlur={() => { 触.current = false; }}
        onClick={灰 ? (e) => { if (!在壳里(e.target)) return; e.stopPropagation(); set开(true); on点灰?.(); } : undefined}
      >
        {children}
      </span>
    </Tooltip>
  );
}

/** 弹框底栏的确认键灰着时也说为什么：<Modal footer={说明脚(why)} okButtonProps={{ disabled }}>，取消、确认两颗和默认底栏一样 */
export const 说明脚 = (why: string | null | undefined | false) =>
  function 底栏(_: ReactNode, { OkBtn, CancelBtn }: { OkBtn: ComponentType; CancelBtn: ComponentType }) {
    return <><CancelBtn /><WhyOff why={why} placement="topRight"><OkBtn /></WhyOff></>;
  };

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
