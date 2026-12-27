"use client";
/** ChannelPicker 的级联框本体（点到渠道选择才取）；渠道树和取值规矩都在 ChannelPicker.tsx */
import { useEffect, useRef } from "react";
import { Cascader } from "antd";
import { 渠道显示名 } from "@/lib/enterprise/channel-main-core";
import { 选中的渠道, type 可选渠道, type 节点 } from "./ChannelPicker";

export default function ChannelCascader({ 树, 当前, 常用们, 开, set开, style, allowClear, disabled, placeholder, onChange, "aria-label": ariaLabel }: {
  树: 节点[];
  当前: string[] | undefined;
  常用们: 可选渠道[];
  开: boolean;
  set开: (开: boolean) => void;
  style?: React.CSSProperties;
  allowClear: boolean;
  disabled?: boolean;
  placeholder: string;
  onChange?: (id: string | null) => void;
  "aria-label"?: string;
}) {
  // 就地改点笔时框还没取到，光标先落在格子上；框来了接过来，点笔后直接打字照旧能搜。触屏不接（不弹键盘，同 ProjectInlineField），别处不抢光标
  const 框 = useRef<React.ComponentRef<typeof Cascader>>(null);
  useEffect(() => {
    const 格 = (框.current as { nativeElement?: HTMLElement } | null)?.nativeElement?.closest(".proj-inline-edit");
    if (格 && 格 === document.activeElement && !window.matchMedia("(pointer: coarse)").matches) 框.current?.focus();
  }, []);
  return (
    <Cascader<节点>
      ref={框}
      aria-label={ariaLabel}
      style={style}
      options={树}
      value={当前}
      allowClear={allowClear}
      disabled={disabled}
      placeholder={placeholder}
      expandTrigger="hover"
      notFoundContent="没有对得上的渠道"
      onChange={(v) => onChange?.(选中的渠道(v))}
      // 点开先显本人最近用过的前 3（T-0252 / T-0280）：没有常用就是原样
      {...(常用们.length ? {
        open: 开,
        onOpenChange: set开,
        popupRender: (menu: React.ReactElement) => (
          <div>
            <div className="chan-recent" role="group" aria-label="常用渠道">
              <span className="chan-recent-t">常用</span>
              {常用们.map((c) => (
                <button key={c.id} type="button" className="chan-recent-i" onMouseDown={(e) => e.preventDefault()} onClick={() => { onChange?.(c.id); set开(false); }}>{渠道显示名(c.name)}</button>
              ))}
            </div>
            {menu}
          </div>
        ),
      } : {})}
      // 每列收窄、长名字一行省略、悬停看全（globals.css .chan-picker-pop；格子上也有 title）
      classNames={{ popup: { root: "chan-picker-pop" } }}
      // 框里只写全称：三级都写出来太长，全称里本来就带着渠道名称和来源
      displayRender={(labels, sel) => {
        const 叶 = sel?.[sel.length - 1] as 节点 | undefined;
        return <span title={叶?.全称}>{叶?.全称 ?? labels[labels.length - 1]}</span>;
      }}
      showSearch={{
        filter: (输入, path) => {
          const k = 输入.trim().toLowerCase();
          if (!k) return true;
          return path.some((n) => (n as 节点).label.toLowerCase().includes(k) || ((n as 节点).全称 ?? "").toLowerCase().includes(k));
        },
        // 搜出来的那一行写全称，比「属性 / 名称 / 来源」三段好认
        render: (_输入, path) => {
          const 末 = path[path.length - 1] as 节点;
          return 末.全称 ? 末.全称 + (末.尾 ?? "") : path.map((n) => (n as 节点).label).join(" / ");
        },
        limit: 50,
      }}
    />
  );
}
