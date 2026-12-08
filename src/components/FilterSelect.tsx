"use client";

import { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import { Input, Select, type InputRef, type SelectProps } from "antd";
import { CheckOutlined, CloseOutlined, SearchOutlined } from "@ant-design/icons";
import type { BaseOptionType, DefaultOptionType } from "antd/es/select";
import { 少选项上限, 没有匹配, 选项个数, 选项匹配 } from "@/lib/filter-search";

/**
 * 列表页筛选下拉（F-050；12-08 UI-1208e A1 改版）：各列表页、复盘页的筛选行统一用它，不在各页各写一套 showSearch。
 *
 *   选项不多于 少选项上限（8，不算「全部 X」，lib/filter-search.ts）：纯点选，外面选择框没有输入框（无光标）、箭头不变放大镜，任何宽度都一样
 *   选项多于 8 个（或页面显式给了 showSearch=true）且选项是 options 数组：外面选择框同样干净无光标，搜索框放进弹出层顶部
 *     （placeholder「搜索负责人…」，由 placeholder「全部负责人」推出），打字实时过滤，回车选第一项，Esc 关
 *   页面自己给了 filterOption / onSearch / showSearch 对象（自定比法）、或多选、或没有 options 数组（子节点写的选项）：照 antd 原样在选择框里打字
 *   showSearch 给 false 一律不出搜索
 *   比法：包含、忽略大小写和首尾空格，比看得见的字（选项匹配）
 *   弹出层默认跟内容走宽（popupMatchSelectWidth=false，页面给了的照页面）、高度按选项数放到 400 封顶，免得少量选项也出滚动条
 *   别的属性原样给 antd Select：筛选的值、地址栏参数、服务端查询都不变
 */
type 选项们 = readonly { value?: unknown; label?: ReactNode; options?: unknown; [k: string]: unknown }[];
/** 过滤 options（分组递归，分组里没剩的整组去掉）；词为空原样 */
function 过滤(os: 选项们, 词: string): 选项们 {
  if (!词.trim()) return os;
  const out: 选项们[number][] = [];
  for (const o of os) {
    if (Array.isArray(o.options)) {
      const 子 = 过滤(o.options as 选项们, 词);
      if (子.length) out.push({ ...o, options: 子 });
    } else if (选项匹配(词, o as never)) out.push(o);
  }
  return out;
}
function 找标签(os: 选项们, v: unknown): ReactNode | undefined {
  for (const o of os) {
    if (Array.isArray(o.options)) { const r = 找标签(o.options as 选项们, v); if (r !== undefined) return r; }
    else if (o.value === v) return o.label as ReactNode;
  }
  return undefined;
}
function 第一项(os: 选项们): 选项们[number] | undefined {
  for (const o of os) {
    if (Array.isArray(o.options)) { const r = 第一项(o.options as 选项们); if (r) return r; }
    else if (!o.disabled && o.value !== "" && o.value !== undefined && o.value !== null) return o;
  }
  return undefined;
}

// 值类型默认 any，和 antd Select 一样：各页 onChange 原来按 Select 写的，换成这个不用逐个补类型
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default function FilterSelect<V = any, O extends BaseOptionType | DefaultOptionType = DefaultOptionType>(props: SelectProps<V, O>) {
  const { showSearch, notFoundContent, onOpenChange, filterOption, onSearch, optionFilterProp, popupRender, popupMatchSelectWidth, listHeight, ...rest } = props;
  const [词, set词] = useState("");
  const [开, set开] = useState(false);
  const 搜框 = useRef<InputRef>(null);
  const 全部 = Array.isArray(rest.options) ? (rest.options as unknown as 选项们) : null;
  const 个数 = 选项个数(rest.options as never);
  const 自定 = typeof showSearch === "object" || !!filterOption || !!onSearch;
  // 搜索形态：无 = 纯点选；弹层 = 搜索框在弹出层；原生 = antd 选择框里打字（自定比法 / 多选 / 子节点选项）
  const 形态: "无" | "弹层" | "原生" = showSearch === false ? "无"
    : 自定 || rest.mode ? "原生"
    : !全部 ? (showSearch === true ? "原生" : "无")
    : showSearch === true || 个数 > 少选项上限 ? "弹层"
    : "无";
  // 列表筛选胶囊（ui-1207）：已选中的 ✕ 清除钮带 aria-label；浮层认 fp-pop（浅色磨砂 + 选中项对勾）
  const 清除 = rest.allowClear === true ? { clearIcon: <CloseOutlined aria-label="清除筛选" role="img" /> } : rest.allowClear;
  const 浮层类 = { ...rest.classNames, popup: { ...(rest.classNames as { popup?: object } | undefined)?.popup, root: ["fp-pop", (rest.classNames as { popup?: { root?: string } } | undefined)?.popup?.root].filter(Boolean).join(" ") } };
  const 页面给的 = typeof showSearch === "object" ? showSearch : {};
  const 搜: SelectProps<V, O>["showSearch"] = 形态 === "原生"
    ? {
        ...页面给的,
        filterOption: 页面给的.filterOption ?? filterOption ?? ((输入, o) => 选项匹配(输入, o as never)),
        optionFilterProp: 页面给的.optionFilterProp ?? optionFilterProp,
        onSearch: (v) => { set词(v); 页面给的.onSearch?.(v); onSearch?.(v); },
      }
    : false;
  const 弹 = 形态 === "弹层";
  // 点开后焦点交给弹层里的搜索框：antd 打开时会把焦点放回选择框，等它放完再抢过来
  useEffect(() => {
    if (!弹 || !开) return;
    const t = setTimeout(() => 搜框.current?.focus(), 30);
    return () => clearTimeout(t);
  }, [弹, 开]);
  const 搜名 = (typeof rest.placeholder === "string" ? rest.placeholder.replace(/^全部/, "") : "") || "";
  const 搜词 = `搜索${搜名}…`;
  const 过滤后 = 弹 && 全部 ? 过滤(全部, 词) : 全部;
  const 关 = () => { set开(false); set词(""); };
  const 渲染 = (menu: ReactElement): ReactElement => {
    const 带搜索 = 弹 ? (
      <>
        <div className="fp-pop-search">
          <Input
            ref={搜框} allowClear size="small" variant="borderless" prefix={<SearchOutlined aria-hidden />}
            placeholder={搜词} aria-label={搜词.replace(/…$/, "")} value={词}
            onChange={(e) => set词(e.target.value)}
            onBlur={关}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Escape") { e.preventDefault(); 关(); }
              else if (e.key === "Enter") {
                e.preventDefault();
                const o = 过滤后 ? 第一项(过滤后) : undefined;
                if (o) { (rest.onChange as ((v: unknown, o: unknown) => void) | undefined)?.(o.value, o); 关(); }
              }
            }}
          />
        </div>
        {menu}
      </>
    ) : menu;
    return popupRender ? popupRender(带搜索 as ReactElement) : (带搜索 as ReactElement);
  };
  const 高 = listHeight ?? Math.min(400, Math.max(256, 个数 * 34 + 12));
  return (
    <Select<V, O>
      menuItemSelectedIcon={<CheckOutlined aria-hidden />}
      popupMatchSelectWidth={popupMatchSelectWidth ?? false}
      listHeight={高}
      {...rest}
      {...(弹 ? { options: 过滤后 as unknown as O[], open: rest.open ?? 开 } : {})}
      // 弹层搜索时 options 被过滤，已选项可能暂时不在里面：选择框上的字照全量选项找，不退成原始值
      labelRender={弹 && 全部 && !rest.labelRender ? ((p) => 找标签(全部, p.value) ?? p.label) : rest.labelRender}
      allowClear={清除}
      classNames={浮层类 as SelectProps<V, O>["classNames"]}
      showSearch={搜}
      popupRender={弹 || popupRender ? 渲染 : undefined}
      notFoundContent={(弹 && 词.trim()) || (形态 === "原生" && 词.trim()) ? 没有匹配 : notFoundContent}
      // 弹层搜索：焦点在搜索框里时 antd 把「选择框失焦」当成要关，这时不关（点外面、选项、Esc 由搜索框的 onBlur / 选中 / Esc 关）
      onSelect={(...a) => { if (弹) 关(); (rest.onSelect as ((...x: unknown[]) => void) | undefined)?.(...a); }}
      onOpenChange={(v) => {
        if (弹 && !v && 搜框.current?.input && document.activeElement === 搜框.current.input) return;
        if (弹) set开(v);
        if (!v) set词("");
        onOpenChange?.(v);
      }}
    />
  );
}
