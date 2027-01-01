"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Button, Checkbox, Input, Select } from "antd";
import { SearchOutlined } from "@/components/icons";
import { 选项匹配, 没有匹配 } from "@/lib/filter-search";
import { 真回车 } from "@/lib/enter-key";
import type { 看谁选了, 线键 } from "@/lib/biz-core/board-pick";

/**
 * 复盘页「看谁」多选（T-1765）：业务线 / 团队 / 成员三组勾选，勾了不收起，点外面或 Esc 收起。
 * 外面的框和弹层样子沿用 FilterSelect（fp-sel / fp-pop / fp-opt），不另起样式。
 * 内联 = 390「看谁」抽屉里：面板直接铺开（不套下拉、不自动弹键盘、整张抽屉一起滚、Esc 交给抽屉）。
 */
export type 看谁项 = { value: string; label: string };
export type 看谁们 = { 选项: 看谁项[]; 团队?: 看谁项[]; 业务线?: 看谁项[] };
export const 没选: 看谁选了 = { 人: [], 队: [], 线: [] };

const 组们 = (们: 看谁们) => [
  { 键: "线" as const, 名: "业务线", 项: 们.业务线 ?? [] },
  { 键: "队" as const, 名: "团队", 项: 们.团队 ?? [] },
  { 键: "人" as const, 名: "成员", 项: 们.选项 },
];

/** 框里的字：没选 = 全部成员；一两项写全；再多 =「某某等 N 项」。全 = 悬停看的那一串 */
export function 看谁字(们: 看谁们, 选: 看谁选了) {
  const 名 = 组们(们).flatMap((g) => g.项.filter((o) => (选[g.键] as string[]).includes(o.value)).map((o) => o.label));
  const 全 = 名.join("、") || "全部成员";
  return { 全, 短: 名.length > 2 ? `${名[0]}等 ${名.length} 项` : 全 };
}

type Props = { 们: 看谁们; 选: 看谁选了; 改: (s: 看谁选了) => void; disabled?: boolean; 内联?: boolean };

export default function WhoPick({ 们, 选, 改, disabled, 内联 }: Props) {
  const [开, set开] = useState(false);
  const [词, set词] = useState("");
  // 铺开时没用键盘之前不亮任何一行（手机上没有「当前行」）
  const 起 = 内联 ? -1 : 0;
  const [高, set高] = useState(起);
  const 号 = useId();
  // 开着时点框是收起：antd 随后那一下「开」不理（记到几时为止，只吃一次）
  const 忽略到 = useRef(0);
  const 框 = useRef<{ nativeElement?: HTMLElement; focus?: () => void } | null>(null);
  const 组 = 组们(们).map((g) => ({ ...g, 项: g.项.filter((o) => !词.trim() || 选项匹配(词, o as never)) })).filter((g) => g.项.length);
  const 平 = 组.flatMap((g) => g.项.map((o) => ({ 键: g.键, value: o.value })));
  const 亮 = Math.min(高, 平.length - 1);
  const 开着 = 开 && !disabled;
  const { 全, 短 } = 看谁字(们, 选);

  const 收 = (回焦 = false) => {
    set开(false); set词(""); set高(起);
    if (回焦) 框.current?.focus?.();
  };
  const 勾 = (o: { 键: "线" | "队" | "人"; value: string }) => {
    const 原 = 选[o.键] as string[];
    const 新 = 原.includes(o.value) ? 原.filter((x) => x !== o.value) : [...原, o.value];
    改({ ...选, [o.键]: o.键 === "线" ? (新 as 线键[]) : 新 });
  };
  // 点外面、焦点移走就收起；Esc 不管焦点在哪都收
  useEffect(() => {
    if (!开着) return;
    const 外 = (e: Event) => {
      const t = e.target as Node;
      // 认弹层的类名，不认 ref：搜索框自动聚焦时面板的 ref 还没挂上，会把刚打开的又收掉
      if ((t as Element).closest?.(".who-pop")) return;
      if (框.current?.nativeElement?.contains(t)) {
        if (e.type !== "pointerdown") return;
        忽略到.current = Date.now() + 500;
      }
      收();
    };
    const 键 = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing) return;
      e.preventDefault(); e.stopPropagation(); 收(true);
    };
    document.addEventListener("pointerdown", 外, true);
    document.addEventListener("focusin", 外, true);
    document.addEventListener("keydown", 键, true);
    return () => {
      document.removeEventListener("pointerdown", 外, true);
      document.removeEventListener("focusin", 外, true);
      document.removeEventListener("keydown", 键, true);
    };
  });
  useEffect(() => {
    if (开着) document.getElementById(`${号}-${亮}`)?.scrollIntoView?.({ block: "nearest" });
  }, [开着, 亮, 号]);

  // 面板先建成元素：antd 重画弹层时只重调 popupRender，里面不许再数数（数过一次，越数越大，一悬停列表就跳走）
  const 面板 = (
    <div
      className={内联 ? "fp-pop who-panel" : "fp-list-wrap"}
      onMouseDown={(e) => { if (!内联 && !(e.target as HTMLElement).closest("input")) e.preventDefault(); }}
      onKeyDown={(e) => {
        if (!内联 || e.key !== "Escape") e.stopPropagation();
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          set高(Math.max(0, Math.min(平.length - 1, 亮 + (e.key === "ArrowDown" ? 1 : -1))));
        } else if (e.key === "Enter" && 真回车(e) && !(e.target as HTMLElement).closest("button")) {
          e.preventDefault();
          if (平[亮]) 勾(平[亮]);
        } else if (e.key === "Tab" && !内联 && !(e.target as HTMLElement).closest("input")) 收(true);
      }}
    >
      <div className="fp-pop-search">
        <Input
          autoFocus={!内联} allowClear size="small" variant="borderless" prefix={<SearchOutlined aria-hidden />}
          placeholder="搜索成员、团队…" aria-label="搜索成员、团队" role="combobox" aria-expanded aria-controls={号}
          aria-activedescendant={亮 >= 0 ? `${号}-${亮}` : undefined}
          value={词} onChange={(e) => { set词(e.target.value); set高(起); }}
        />
      </div>
      <div id={号} role="listbox" aria-multiselectable aria-label="看谁" className={内联 ? undefined : "fp-list"}>
        {组.length ? 组.map((g) => (
          <div key={g.键} role="group" aria-label={g.名} className="fp-group">
            {g.名}
            {g.项.map((o) => {
              const i = 平.findIndex((p) => p.键 === g.键 && p.value === o.value);
              const 勾了 = (选[g.键] as string[]).includes(o.value);
              return (
                <div
                  key={o.value} id={`${号}-${i}`} role="option" aria-selected={勾了} tabIndex={-1}
                  className={`fp-opt who-opt${勾了 ? " fp-opt-selected" : ""}${i === 亮 ? " fp-opt-active" : ""}`}
                  onMouseEnter={() => set高(i)} onClick={() => 勾({ 键: g.键, value: o.value })}
                  onKeyDown={(e) => { if (e.key === " ") { e.preventDefault(); 勾({ 键: g.键, value: o.value }); } }}
                >
                  <Checkbox checked={勾了} tabIndex={-1} aria-hidden className="who-opt-box" />
                  <span className="fp-opt-label">{o.label}</span>
                </div>
              );
            })}
          </div>
        )) : <div className="fp-empty">{没有匹配}</div>}
      </div>
      <div className="who-clear">
        <Button type="link" size="small" disabled={!(选.人.length + 选.队.length + 选.线.length)} onClick={() => 改(没选)}>清空</Button>
      </div>
    </div>
  );

  if (内联) return 面板;
  return (
    <Select
      ref={框 as never} className="data-shell-who fp-sel" aria-label="看谁的" disabled={disabled}
      classNames={{ popup: { root: "fp-pop who-pop" } }} popupMatchSelectWidth={false} styles={{ popup: { root: { width: 240 } } }}
      value={短} title={全} labelRender={() => <span>{短}</span>} options={[]}
      open={开着} popupRender={() => 面板}
      // 关只走 收()：焦点进弹层搜索框时 antd 也会报关，不理
      onOpenChange={(v) => {
        if (!v) return;
        if (Date.now() >= 忽略到.current) set开(true);
        忽略到.current = 0;
      }}
    />
  );
}
