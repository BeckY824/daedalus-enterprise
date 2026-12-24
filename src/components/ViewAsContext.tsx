"use client";

import { ConfigProvider } from "antd";
import { createContext, createElement, useContext, type ComponentType, type ReactNode } from "react";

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

/** 整块改动区（设置各段）：看别人时里面的原生钮和输入框整块禁用；本人视角原样不套壳 */
export function ViewOnlyArea({ children }: { children: ReactNode }) {
  const 视图中 = useViewAs();
  if (!视图中) return children;
  return createElement(ConfigProvider, { componentDisabled: true }, createElement("fieldset", { disabled: true, style: { display: "contents" } }, children));
}

/**
 * 页面组件套一层：看别人时把写能力的 props 换掉（多半就是只读管理员那几个旗），组件里不用每颗钮各判一遍。
 * 没在切换时原样传，本人视角一个钮不少。新页面有写入钮而没走这里或 useViewAs，tests/view-as-write-guard.test.ts 会红。
 */
export function 看别人时收<P extends object>(组件: ComponentType<P>, 收: Partial<P> | ((props: P) => Partial<P>)) {
  return function ViewAsGate(props: P) {
    const 视图中 = useViewAs();
    return createElement(组件, 视图中 ? { ...props, ...(typeof 收 === "function" ? 收(props) : 收) } : props);
  };
}
