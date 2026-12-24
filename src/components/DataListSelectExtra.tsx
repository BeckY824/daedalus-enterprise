import type { ReactNode } from "react";

/** 列写了 并勾选（合并后勾选列的宽）：有勾选框时它不单占一列，和勾选框挤一格，排在右边（紧挨名字列） */
/** title / render 用 antd 列自己的类型收（列<T> 直接传得进来）；这里只按 ReactNode 摆 */
export type 并勾选列 = { 并勾选?: number; title?: unknown; render?: (value: never, row: never, index: number) => unknown };

export function 并勾选框<T>(c: 并勾选列 | undefined) {
  if (!c) return undefined;
  const 格 = (a: ReactNode, b: ReactNode) => <span className="dl-sel-with">{a}{b}</span>;
  return {
    columnWidth: c.并勾选,
    columnTitle: (勾: ReactNode) => 格(勾, c.title as ReactNode),
    renderCell: (_: boolean, row: T, index: number, 勾: ReactNode) => 格(勾, c.render?.(undefined as never, row as never, index) as ReactNode),
  };
}
