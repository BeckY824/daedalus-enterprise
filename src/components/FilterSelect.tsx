"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import { Input, Select, type InputRef, type SelectProps } from "antd";
import { CheckOutlined, CloseOutlined, SearchOutlined } from "@/components/icons";
import type { BaseOptionType, DefaultOptionType } from "antd/es/select";
import { 少选项上限, 没有匹配, 节点文字, 选项个数, 选项匹配 } from "@/lib/filter-search";
import { 真回车 } from "@/lib/enter-key";

/**
 * 列表页筛选下拉（F-050；12-08 UI-1208e A1 改版）：各列表页、复盘页的筛选行统一用它，不在各页各写一套 showSearch。
 *
 *   选项不多于 少选项上限（12，不算「全部 X」，lib/filter-search.ts；固定枚举一般不超过 12）：纯点选，外面选择框没有输入框（无光标）、箭头不变放大镜，任何宽度都一样
 *   选项多于 12 个且选项是 options 数组：外面选择框同样干净无光标，搜索框放进弹出层顶部；页面显式给 showSearch=true 只决定走弹层自画列表，不多于 12 项仍不出搜索框（列表自己拿焦点，键盘照样能用）
 *     （placeholder「搜索负责人…」，由 placeholder「全部负责人」推出），打字实时过滤；弹出层里是自己画的 role=listbox 列表（不用 antd 的菜单，避开 rc-select 的选项锁），
 *     上下键移高亮、回车选高亮项（直接拿选项对象）、Esc 关（开着时 document 上捕获，不依赖焦点在哪）、Tab 关并回胶囊让浏览器往后跳；点外面（pointerdown，含触屏；弹层根 .fp-pop 里含 popupRender 外加的内容都算里面）、焦点移走关；onOpenChange 只在真开 / 关时报
 *   页面自己给了 filterOption / onSearch / showSearch 对象（自定比法）、或多选、或没有 options 数组（子节点写的选项）：照 antd 原样在选择框里打字
 *   showSearch 给 false 一律不出搜索
 *   比法：包含、忽略大小写和首尾空格，比看得见的字（选项匹配）
 *   弹出层默认跟内容走宽（popupMatchSelectWidth=false，页面给了的照页面）；自画列表高度走 CSS 变量 --fp-list-max（页面给的 listHeight 优先；带搜索框默认 360，不带搜索框按选项数放到一次放下），免得少量选项也出滚动条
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
/** 拍平成可选项（跳过分组头、禁用项），顺序同屏幕 */
function 拍平可选(os: 选项们): 选项们[number][] {
  const out: 选项们[number][] = [];
  for (const o of os) {
    if (Array.isArray(o.options)) out.push(...拍平可选(o.options as 选项们));
    else if (!o.disabled) out.push(o);
  }
  return out;
}
function 总数(os: 选项们 | null): number {
  let n = 0;
  for (const o of os ?? []) n += Array.isArray(o.options) ? 总数(o.options as 选项们) : 1;
  return n;
}
/** 默认高亮：第一个值非空的选项（跳过「全部 X」），没有就第 0 个 */
function 默认高亮(可选: 选项们[number][]): number {
  const i = 可选.findIndex((o) => o.value !== "" && o.value !== undefined && o.value !== null);
  return i < 0 ? 0 : i;
}

/** 全站同一时间最多开一个 FilterSelect：打开时把上一个（模块级记着）关掉 */
let 当前开着: (() => void) | null = null;

// 值类型默认 any，和 antd Select 一样：各页 onChange 原来按 Select 写的，换成这个不用逐个补类型
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default function FilterSelect<V = any, O extends BaseOptionType | DefaultOptionType = DefaultOptionType>(props: SelectProps<V, O>) {
  const { showSearch, notFoundContent, onOpenChange, filterOption, onSearch, optionFilterProp, popupRender, popupMatchSelectWidth, listHeight, ...rest } = props;
  const [词, set词] = useState("");
  const [开, set开] = useState(false);
  const [高, set高] = useState(0);
  const 开ref = useRef(false);
  const 开时刻 = useRef(0);
  const 忽略到 = useRef(0); // 点选择框收起时，antd 随后那一下「开」要忽略：记到几时为止（500ms 内的下一次开只吃一次），触屏拖动没有后续也会自己过期
  const 搜框 = useRef<InputRef>(null);
  const 选框 = useRef<{ nativeElement?: HTMLElement; focus?: () => void } | null>(null);
  const 弹根 = useRef<HTMLDivElement>(null);
  const 列表ref = useRef<HTMLDivElement | null>(null);
  const 列表号 = useId();
  const 全部 = Array.isArray(rest.options) ? (rest.options as unknown as 选项们) : null;
  const 个数 = 选项个数(rest.options as never);
  const 自定 = typeof showSearch === "object" || !!filterOption || !!onSearch;
  // 搜索形态：无 = 纯点选；弹层 = 弹出层里自己画的列表（选项多时顶部带搜索框）；原生 = antd 选择框里打字（自定比法 / 多选 / 子节点选项）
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
  const 带搜索框 = 弹 && 个数 > 少选项上限; // 不多于 12 项不出搜索框（列表自己拿焦点，键盘照样能用）
  const 搜名 = (typeof rest.placeholder === "string" ? rest.placeholder.replace(/^全部/, "") : "") || "";
  const 搜词 = `搜索${搜名}…`;
  const 过滤后 = 弹 && 全部 ? 过滤(全部, 词) : 全部;
  const 可选 = 弹 && 过滤后 ? 拍平可选(过滤后) : [];
  const 高亮 = Math.min(高, Math.max(0, 可选.length - 1));
  const 开着 = rest.open ?? 开;

  // 开关：只在真正变化时转给调用方（点外面、Esc、回车、选中关闭都走这里）
  const 设开ref = useRef<(v: boolean) => void>(() => {});
  const [关我] = useState(() => () => 设开ref.current(false));
  const 设开 = (v: boolean) => {
    if (开ref.current === v) return;
    开ref.current = v; set开(v); 开时刻.current = Date.now();
    if (v) { if (当前开着 && 当前开着 !== 关我) 当前开着(); 当前开着 = 关我; }
    else if (当前开着 === 关我) 当前开着 = null;
    if (v) set高(默认高亮(弹 && 全部 ? 拍平可选(全部) : []));
    else set词("");
    onOpenChange?.(v);
  };
  useLayoutEffect(() => { 设开ref.current = 设开; });
  useEffect(() => () => { if (当前开着 === 关我) 当前开着 = null; }, [关我]);
  const 回选择框 = () => 选框.current?.nativeElement?.querySelector("input")?.focus({ preventScroll: true });
  const 选中 = (o: 选项们[number]) => {
    (rest.onSelect as ((v: unknown, o: unknown) => void) | undefined)?.(o.value, o);
    if (o.value !== (rest.value as unknown)) (rest.onChange as ((v: unknown, o: unknown) => void) | undefined)?.(o.value, o);
    设开(false); 回选择框();
  };

  // 打开后下一帧把焦点交给搜索框（没有搜索框就交给 listbox 列表本身，键盘照样能用），再短重试一次防 antd 把焦点放回选择框；焦点已经在弹层里（含 popupRender 外加的内容）就不抢
  const 弹池 = () => 弹根.current?.closest(".fp-pop") ?? null;
  const 聚焦 = () => {
    if (!开ref.current) return;
    const el = 搜框.current?.input ?? 列表ref.current;
    const a = document.activeElement;
    if (!el || a === el || (a && 弹池()?.contains(a))) return;
    el.focus({ preventScroll: true });
  };
  useLayoutEffect(() => { if (弹 && 开) 聚焦(); }); // 每次渲染后焦点不在弹层里才聚，把没到位的空档压到最短
  useEffect(() => {
    if (!弹 || !开) return;
    // 弹层第二次起是「显示出来」而不是「挂上」，ref 回调赶不上：逐帧试到聚上为止（最多 8 帧），再补一次 60ms 防 antd 把焦点放回选择框
    let 帧号 = 0, n = 0;
    const 逐帧 = () => { 聚焦(); if (++n < 8 && document.activeElement !== (搜框.current?.input ?? 列表ref.current)) 帧号 = requestAnimationFrame(逐帧); };
    帧号 = requestAnimationFrame(逐帧);
    const 重试 = setTimeout(聚焦, 60);
    // 弹层从隐藏变显示时（第二次起）尺寸会变：赶在画出来之前就聚上
    const 观 = 弹根.current && typeof ResizeObserver !== "undefined" ? new ResizeObserver(聚焦) : null;
    if (观 && 弹根.current) 观.observe(弹根.current);
    return () => { cancelAnimationFrame(帧号); clearTimeout(重试); 观?.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [弹, 开]);
  // 点外面（含触屏）、焦点移到别处关；点选择框自己的外壳 = 收起（清除钮不算）
  useEffect(() => {
    if (!弹 || !开) return;
    const 外面 = (e: Event) => {
      const t = e.target as Node | null;
      if (!t) return;
      const 元素 = t instanceof Element ? t : t.parentElement;
      if (元素 && 弹池()?.contains(元素)) { // 弹层根里的都算里面：含 popupRender 在列表外加的内容
        // 点到滚动条、分组头、空白处焦点会掉到 body：下一帧还给搜索框 / 列表（点在输入类控件上的不管）
        if (e.type === "pointerdown" && !元素.closest("input,textarea,select,button,a,[contenteditable]")) requestAnimationFrame(聚焦);
        return;
      }
      const 壳 = 选框.current?.nativeElement;
      if (壳?.contains(t)) {
        // antd 打开后会把焦点放回选择框：当场还给弹层（只在打开那一阵，之后键盘从选择框上也能接）
        if (e.type === "focusin") { if (Date.now() - 开时刻.current < 400) queueMicrotask(聚焦); return; }
        if ((t as HTMLElement).closest?.(".ant-select-clear")) return;
        忽略到.current = Date.now() + 500;
        设开(false);
        return;
      }
      设开(false);
    };
    document.addEventListener("pointerdown", 外面, true);
    document.addEventListener("focusin", 外面, true);
    return () => { document.removeEventListener("pointerdown", 外面, true); document.removeEventListener("focusin", 外面, true); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [弹, 开]);
  // 每次打开列表回到顶：上次滚到哪都不留，第一项不被裁
  useLayoutEffect(() => { if (弹 && 开) { const l = document.getElementById(列表号); if (l) l.scrollTop = 0; } }, [弹, 开, 列表号]);
  // 同上再补两帧：antd 重开时弹层可能还带着 display:none（hidden 类下一拍才去掉），layout 阶段写 scrollTop 落在没有版面的元素上不生效，显示后又回到上次的位置（f050 mini 高负载偶发 scrollTop 338≠0）
  useEffect(() => {
    if (!弹 || !开) return;
    let 二: number | undefined;
    const 一 = requestAnimationFrame(() => { 二 = requestAnimationFrame(() => { const l = document.getElementById(列表号); if (l && l.scrollTop !== 0) l.scrollTop = 0; }); });
    return () => { cancelAnimationFrame(一); if (二 !== undefined) cancelAnimationFrame(二); };
  }, [弹, 开, 列表号]);
  // 高亮项滚进可见
  useEffect(() => {
    if (!弹 || !开) return;
    document.getElementById(`${列表号}-${高亮}`)?.scrollIntoView?.({ block: "nearest" });
  }, [弹, 开, 高亮, 列表号, 词]);

  // Esc：下拉开着时在 document 上捕获，不看焦点在哪（刚点开、焦点还没进弹层也能关）；全站同时只开一个，所以只关自己
  useEffect(() => {
    if (!弹 || !开) return;
    const f = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing) return;
      e.preventDefault(); e.stopPropagation();
      设开ref.current(false); 回选择框();
    };
    document.addEventListener("keydown", f, true);
    return () => document.removeEventListener("keydown", f, true);
  }, [弹, 开]);
  // 选择框 input 的 aria-controls 指向自画列表（rc-select 默认的 ${id}_list 已不渲染）；关了还原
  useLayoutEffect(() => {
    if (!弹 || !开) return;
    const 入 = 选框.current?.nativeElement?.querySelector("input");
    if (!入) return;
    const 原 = 入.getAttribute("aria-controls");
    入.setAttribute("aria-controls", 列表号);
    return () => { if (原 === null) 入.removeAttribute("aria-controls"); else 入.setAttribute("aria-controls", 原); };
  }, [弹, 开, 列表号]);

  // 上下键、回车、Esc；弹层里和（焦点还没来得及移走的）选择框上共用。返回是否已处理
  const 按键 = (e: { key: string; isComposing?: boolean; keyCode?: number; ctrlKey: boolean; metaKey: boolean; altKey: boolean; preventDefault: () => void; nativeEvent?: { isComposing?: boolean } }): boolean => {
    if (e.nativeEvent?.isComposing || (e as { isComposing?: boolean }).isComposing || e.key === "Process") return false;
    if (e.key === "Tab") { 设开(false); 回选择框(); return true; } // 不 preventDefault：焦点已回胶囊，浏览器接着从胶囊往后跳
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); set高(Math.max(0, Math.min(可选.length - 1, 高亮 + (e.key === "ArrowDown" ? 1 : -1)))); return true; }
    if (e.key === "Escape") { e.preventDefault(); 设开(false); 回选择框(); return true; }
    if (e.key === "Enter" && !真回车(e)) return false;
    if (e.key === "Enter") { e.preventDefault(); const o = 可选[高亮]; if (o) 选中(o); return true; }
    // 点开后焦点还没到搜索框就敲的字：落在选择框上会丢，这里接住、放进搜索框
    if (带搜索框 && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && document.activeElement !== 搜框.current?.input) {
      e.preventDefault();
      const 新 = 词 + e.key;
      set词(新); set高(默认高亮(拍平可选(过滤(全部 ?? [], 新))));
      搜框.current?.focus({ preventScroll: true });
      return true;
    }
    return false;
  };
  // 焦点还在选择框上时（刚点开、焦点没到弹层前）的按键也接住：文档级听，选择框自己的 onKeyDown 不一定转出来
  const 按键ref = useRef(按键);
  useLayoutEffect(() => { 按键ref.current = 按键; });
  useEffect(() => {
    if (!弹 || !开) return;
    const f = (e: KeyboardEvent) => {
      const 壳 = 选框.current?.nativeElement;
      if (!壳 || !(e.target instanceof Node) || !壳.contains(e.target)) return;
      if (按键ref.current(e)) e.stopPropagation();
    };
    document.addEventListener("keydown", f, true);
    return () => document.removeEventListener("keydown", f, true);
  }, [弹, 开]);
  // 非自画列表（≤12 项走 antd 菜单、多选、原生搜索）：rc-select 默认 Tab 会选中高亮项。开着时在 document 捕获 Tab，拦住不让 antd 收到，只收起、焦点留在胶囊，不 preventDefault（浏览器接着往后跳）
  useEffect(() => {
    if (弹 || !开) return;
    const f = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || e.isComposing) return;
      const 壳 = 选框.current?.nativeElement;
      if (!壳 || !(e.target instanceof Node) || !壳.contains(e.target)) return;
      e.stopPropagation();
      设开ref.current(false); 回选择框();
    };
    document.addEventListener("keydown", f, true);
    return () => document.removeEventListener("keydown", f, true);
  }, [弹, 开]);
  const 弹层高 = listHeight ?? (带搜索框 ? 360 : Math.max(256, 总数(全部) * 34 + 12));
  const 渲染 = (menu: ReactElement): ReactElement => {
    let 序 = 0;
    const 画 = (os: 选项们): ReactNode[] => os.map((o, i) => {
      if (Array.isArray(o.options)) return <div key={`g${i}`} role="presentation" className="fp-group">{o.label}<div role="group" aria-label={节点文字(o.label as ReactNode) || undefined}>{画(o.options as 选项们)}</div></div>;
      const 禁 = !!o.disabled;
      const 号 = 禁 ? -1 : 序++;
      const 选了 = o.value === (rest.value as unknown);
      return (
        <div
          key={`o${i}`} id={禁 ? undefined : `${列表号}-${号}`} role="option" aria-selected={选了} aria-disabled={禁 || undefined}
          className={["fp-opt", 选了 && "fp-opt-selected", !禁 && 号 === 高亮 && "fp-opt-active", 禁 && "fp-opt-disabled"].filter(Boolean).join(" ")}
          onMouseDown={(e) => e.preventDefault()}
          onMouseEnter={() => { if (!禁) set高(号); }}
          onClick={() => { if (!禁) 选中(o); }}
        >
          <span className="fp-opt-label">{o.label as ReactNode}</span>
          {选了 && <CheckOutlined className="fp-opt-check" aria-hidden />}
        </div>
      );
    });
    const 带搜索 = 弹 ? (
      <div
        ref={(el) => { 弹根.current = el; if (el && 开ref.current) 聚焦(); }} className="fp-list-wrap"
        onMouseDown={(e) => { if (!(e.target as HTMLElement).closest?.("input")) e.preventDefault(); }} // 点分组头、滚动条、空白：焦点留在搜索框 / 列表里，之后打字照进搜索框
        onKeyDown={(e) => { e.stopPropagation(); 按键(e); }}
      >
        {带搜索框 && (
          <div className="fp-pop-search">
            <Input
              ref={搜框} allowClear size="small" variant="borderless" prefix={<SearchOutlined aria-hidden />}
              placeholder={搜词} aria-label={搜词.replace(/…$/, "")} aria-controls={列表号} aria-activedescendant={可选.length ? `${列表号}-${高亮}` : undefined}
              value={词}
              onChange={(e) => { set词(e.target.value); set高(默认高亮(拍平可选(过滤(全部 ?? [], e.target.value)))); }}
            />
          </div>
        )}
        <div
          id={列表号} role="listbox" aria-label={搜名 || (typeof rest["aria-label"] === "string" ? rest["aria-label"] : undefined)} className="fp-list"
          tabIndex={带搜索框 ? undefined : -1} aria-activedescendant={!带搜索框 && 可选.length ? `${列表号}-${高亮}` : undefined}
          ref={(el) => { 列表ref.current = el; el?.style.setProperty("--fp-list-max", `${弹层高}px`); }}
        >
          {过滤后 && 过滤后.length ? 画(过滤后) : <div className="fp-empty">{没有匹配}</div>}
        </div>
      </div>
    ) : menu;
    return popupRender ? popupRender(带搜索 as ReactElement) : (带搜索 as ReactElement);
  };
  // 含「全部 X」那一行：不多于 12 项一次放下不出滚动条；多于的 antd 菜单形态用不到（走自画列表），给 400
  const 高度 = listHeight ?? (个数 <= 少选项上限 ? Math.max(256, 总数(全部) * 34 + 12) : 400);
  return (
    <Select<V, O>
      ref={选框 as never}
      menuItemSelectedIcon={<CheckOutlined aria-hidden />}
      popupMatchSelectWidth={popupMatchSelectWidth ?? false}
      listHeight={高度}
      {...rest}
      open={开着}
      allowClear={清除}
      classNames={浮层类 as SelectProps<V, O>["classNames"]}
      showSearch={搜}
      popupRender={弹 || popupRender ? 渲染 : undefined}
      notFoundContent={形态 === "原生" && 词.trim() ? 没有匹配 : notFoundContent}
      onOpenChange={(v) => {
        if (弹) { // antd 报的「关」（焦点移进弹层搜索框也算）一律不理，关只走 设开(false)
          if (v) { if (Date.now() < 忽略到.current) { 忽略到.current = 0; return; } 忽略到.current = 0; 设开(true); }
          return;
        }
        设开(v);
      }}
    />
  );
}
