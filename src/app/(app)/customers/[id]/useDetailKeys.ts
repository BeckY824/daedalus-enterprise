"use client";

/**
 * 客户详情的键（T-0285）：C = 记沟通、T = 建待办、Alt+↑↓ = 上一位 / 下一位客户。
 * 按键就是替人点页面上那颗按钮（同 ⌘N，见 CommandBar）：按钮不在（没权限）、灰着，按键就不动；不另写一条能写数据的路。
 * 按钮这样认：C / T 带 data-detail-key（FoldSplit 的 键），上下位是 CustomerStep 那两颗（换人、排队、拦没存的都是它原来那套）。
 * Esc 不在这里管：antd 的弹窗 / 抽屉 / 浮层自己按栈一次收一层，填过字的先问「放弃填的内容？」（components/form-guard.tsx）。
 */
import { useEffect } from "react";
import { 有弹层 } from "@/lib/swap-guard";

const 上下位: Record<string, string> = { ArrowUp: "rec-step-prev", ArrowDown: "rec-step-next" };
/** 这些地方的键归它们自己：打字、选择框按字母跳项、方向键换项 */
const 打字处 = "input, textarea, select, [contenteditable]:not([contenteditable='false']), [role='textbox'], [role='combobox'], [role='listbox'], [role='menu']";

function 按键(e: KeyboardEvent) {
  // 选字那几下：Safari 只给 keyCode 229（同 lib/enter-key.ts 的 真回车）
  if (e.defaultPrevented || e.repeat || e.isComposing || e.keyCode === 229) return;
  if (e.metaKey || e.ctrlKey || e.shiftKey) return;
  const 键 = e.key.toUpperCase();
  const 选 = e.altKey ? 上下位[e.key] && `[data-testid="${上下位[e.key]}"]` : (键 === "C" || 键 === "T") && `button[data-detail-key="${键}"]`;
  if (!选) return;
  if ([e.target, document.activeElement].some((x) => x instanceof Element && x.closest(打字处)) || 有弹层()) return;
  // 正在换到别的客户、内容还没到：这时记的会记到上一位头上
  if (!e.altKey && document.querySelector('[data-testid="rec-step"][data-moving]')) return;
  const 钮 = Array.from(document.querySelectorAll<HTMLElement>(选)).find((x) => x.getClientRects().length > 0);
  if (!钮 || 钮.matches(":disabled, [aria-disabled='true']")) return;
  e.preventDefault();
  钮.click();
}

export function useDetailKeys() {
  useEffect(() => {
    window.addEventListener("keydown", 按键);
    return () => window.removeEventListener("keydown", 按键);
  }, []);
}
