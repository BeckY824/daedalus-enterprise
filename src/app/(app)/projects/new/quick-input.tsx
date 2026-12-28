"use client";

/**
 * 大表单里的打字格（T-1475）：手机上每打一个字整张建档表单重画一遍，字跟不上手。
 * 这里自己存正在打的字，打字时只重画这一格；值照样交给表单，但排在打字后面（startTransition，下一个字能打断它）。
 * 失焦、点任何地方、回车、关页面之前用 flushSync 交清：监听挂在 window 的捕获阶段，早于 React 的处理函数，
 * 所以表单自己的 onBlur、onPressEnter、保存拿到的都是最后那个字。
 * 拼音没上屏的半截不交，上屏那一下再交；点了别的按钮（苹果手机上可能不失焦）、向导要读稿时才连半截一起交。只在手机宽这样做，电脑宽照旧每个字当场交。
 */
import { startTransition, useContext, useLayoutEffect, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { 刷新前事件 } from "@/lib/stale-deploy";
import { 打字把手 } from "./quick-handle";

type 改动 = string | { target: { value: string } };
export type 快格 = { value: string; onChange: (e: 改动) => void };

const 是打字框 = (e: Event) => e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
const 是手机宽 = () => window.matchMedia("(max-width: 767.98px)").matches;

/** 一格的账：正在打的字、交给表单的字、表单画到的字。放在组件外面，画的时候不读它 */
function 记账(起: string) {
  let 字 = 起, 表单 = 起, 交过 = 起, 拼 = false;
  let 在途: string[] = [];
  let 收: (v: string) => void = () => {};
  const 交 = () => { 交过 = 字; 在途.push(字); 收(字); };
  return {
    /** 表单画完一次：外面改了值就叫格子换成外面的 */
    画到(value: string, onChange: (v: string) => void, 换字: (v: string) => void) {
      const 变了 = value !== 表单;
      收 = onChange;
      表单 = value;
      if (value === 字) { 在途 = []; return; }
      if (!变了) return; // 只是自己重画：正在打的留着
      // 表单刚画到我先前交的某个字，后面还有没画到的：不拿它盖正在打的
      const 到 = 在途.indexOf(value);
      if (到 >= 0) { 在途.splice(0, 到 + 1); return; }
      // 外面改的（粘贴聊天、拍名片、「暂时不知道」、清空）：换成外面的
      在途 = []; 字 = 交过 = value;
      换字(value);
    },
    打(v: string) {
      字 = v;
      if (拼) return;
      if (是手机宽()) startTransition(交); else 交();
    },
    交清(拼着也交 = false) { if ((拼着也交 || !拼) && 字 !== 表单) flushSync(交); },
    /** 清草稿：挂着的字不要了，退回表单上的 */
    作废(换字: (v: string) => void) { 在途 = []; 字 = 交过 = 表单; 换字(字); },
    拼起() { 拼 = 是手机宽(); },
    拼完() { 拼 = false; if (字 !== 交过) startTransition(交); },
    卸() { if (字 !== 交过) 交(); },
  };
}

export default function QuickInput({ value, onChange, 不收, children }: {
  value: string;
  onChange: (v: string) => void;
  /** 不是人打的字（下拉里选中一项时控件报上来的选项值），格子里不显示、也不交 */
  不收?: (v: string) => boolean;
  children: (快: 快格) => ReactNode;
}) {
  const [字, set字] = useState(value);
  const [账] = useState(() => 记账(value));
  const 把 = useContext(打字把手);

  useLayoutEffect(() => { 账.画到(value, onChange, set字); }, [账, value, onChange]);

  useLayoutEffect(() => {
    const 摘 = 把?.登记({ 交清: 账.交清, 作废: () => 账.作废(set字) });
    const 按键 = (e: KeyboardEvent) => { if (!e.isComposing && (e.ctrlKey || e.metaKey || ["Enter", "Tab", "Escape"].includes(e.key))) 账.交清(); };
    const 事们: [string, (e: never) => void][] = [
      ...["pointerdown", "focusout", "pagehide", "beforeunload", "visibilitychange", 刷新前事件].map((事): [string, () => void] => [事, () => 账.交清()]),
      ["click", (e: Event) => 账.交清(!是打字框(e))],
      ["keydown", 按键], ["compositionstart", 账.拼起], ["compositionend", 账.拼完],
    ];
    for (const [事, 做] of 事们) window.addEventListener(事, 做 as EventListener, true);
    return () => {
      for (const [事, 做] of 事们) window.removeEventListener(事, 做 as EventListener, true);
      账.卸();
      摘?.();
    };
  }, [账, 把]);

  return children({
    value: 字,
    onChange: (e) => {
      const v = typeof e === "string" ? e : e.target.value;
      if (不收?.(v)) return;
      set字(v);
      账.打(v);
    },
  });
}
