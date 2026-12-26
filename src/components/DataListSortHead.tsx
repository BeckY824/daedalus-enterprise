/** DataList 的表头排序点击（从 DataList.tsx 拆出） */
import type { SortOrder } from "antd/es/table/interface";
import { 下一序, type 排序态 } from "@/lib/sort-cycle";
import type { 列 } from "./DataList";
import { 列键 } from "./DataListCards";

/** 可点表头排序的列：点一下（或回车）按 lib/sort-cycle 的三态循环走，回默认时 order 给 null */
export function 排表头<T>(c: 列<T>, 排序: (key: string, order: SortOrder) => void) {
  const 点 = () => 排序(列键(c), 下一序(c.sortOrder as 排序态 | undefined, c.sortDirections?.[0] === "descend" ? "descend" : "ascend"));
  return {
    onHeaderCell: (col: unknown) => {
      const 原 = c.onHeaderCell?.(col as never) ?? {};
      return {
        ...原,
        onClick: (e: React.MouseEvent<HTMLElement>) => { 原.onClick?.(e); 点(); },
        onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => { 原.onKeyDown?.(e); if (e.key === "Enter") 点(); },
      };
    },
  };
}
