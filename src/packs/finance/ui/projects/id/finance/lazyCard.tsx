/**
 * 财务卡片的懒加载（T-1374）。用 React 的 lazy：next/dynamic 会按构建清单发预取，清单里有没落盘的文件，页面就冒 404。
 * 每张卡自带 Suspense、占位留空：客户端后出现的卡在取文件时只空着自己那一格，不牵动整页。
 */
import { lazy, Suspense, type ComponentType } from "react";

export function 懒卡<P extends object>(取: () => Promise<{ default: ComponentType<P> }>) {
  const 卡 = lazy(取) as unknown as ComponentType<P>;
  return function 懒卡位(props: P) {
    return <Suspense fallback={null}><卡 {...props} /></Suspense>;
  };
}
