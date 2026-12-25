"use client";

import { ConfigProvider } from "antd";
import { cloneElement, createContext, createElement, useContext, type ComponentType, type HTMLAttributes, type KeyboardEvent, type ReactElement, type ReactNode } from "react";

/**
 * 这一页是不是在切换视图（壳 AppShell 给值）。看别人时页面上不摆点了没用的钮，全站只认这一个判断。
 * 真正的拒绝在服务端（lib/enterprise/view-as.ts），这里只是让人别白点。没有壳的地方算没在切换。
 */
const 切换视图Context = createContext(false);

export const 切换视图Provider = 切换视图Context.Provider;

export const useViewAs = () => useContext(切换视图Context);

/** 整块只给本人看时套它，组件里不用另取 useViewAs */
export function Self才摆({ children }: { children: ReactNode }) {
  return useViewAs() ? null : children;
}

/** 设置里只有看和查的段（翻页、展开、查客户、加载更早要能用），看别人时不整段禁用；段里个别写入钮自己用 useViewAs 收 */
const 只看段 = new Set(["audit", "exports", "blocks", "merges", "attach-usage", "feature-usage", "perm", "rules", "license", "trash"]);

/** 写的段里只看的小开关（换月、展开、点开看数）：fieldset 禁用管得到 button / antd 钮，看别人时换成不是表单控件的元素，照常能点；本人视角是原来那颗 */
export function Read钮({ 本人, ...props }: HTMLAttributes<HTMLElement> & { 本人?: ReactElement } & Record<`data-${string}`, string>) {
  const 视图中 = useViewAs();
  if (!视图中) return 本人 ? cloneElement(本人, props) : createElement("button", { type: "button", ...props }); // 外层 Popover 递进来的 onClick / ref 要接到真钮上
  const 按键 = (e: KeyboardEvent<HTMLElement>) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.currentTarget.click(); } };
  return createElement("a", { role: "button", tabIndex: 0, onKeyDown: 按键, ...props });
}

/** 设置各段：看别人时要写的段里原生钮和输入框整块禁用；只看的段、本人视角原样不套壳 */
export function ViewOnlyArea({ children, 段 }: { children: ReactNode; 段?: string }) {
  const 视图中 = useViewAs();
  if (!视图中 || (段 && 只看段.has(段))) return children;
  return createElement(ConfigProvider, { componentDisabled: true }, createElement("fieldset", { disabled: true, style: { display: "contents" } }, children));
}

/**
 * 页面组件套一层：看别人时把写能力的 props 换掉（多半就是只读管理员那几个旗），组件里不用每颗钮各判一遍。
 * 没在切换时原样传，本人视角一个钮不少。新页面有写入钮而没走这里或 useViewAs，tests/view-as-write-guard.test.ts 会红。
 */
export function 看别人时收<P extends object>(组件: ComponentType<P>, 收: NoInfer<Partial<P> | ((props: P) => Partial<P>)>) {
  return function ViewAsGate(props: P) {
    const 视图中 = useViewAs();
    return createElement(组件, 视图中 ? { ...props, ...(typeof 收 === "function" ? 收(props) : 收) } : props);
  };
}
