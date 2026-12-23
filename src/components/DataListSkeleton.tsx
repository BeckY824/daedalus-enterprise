"use client";

import Skeleton from "@/components/Skeleton";

/** 取数中、原来又一行都没有时摆的占位（骨架行要有行可摆）。id 只给 rowKey 用 */
export const 占位行 = [{ id: "skel-0" }, { id: "skel-1" }, { id: "skel-2" }] as never[];
/** 取数中每一格换成一条灰条：td 的属性（类名、固定列的位置）照留，只换里面的东西 */
export const 骨架格 = {
  body: {
    cell: ({ children: _旧, ...td }: React.TdHTMLAttributes<HTMLTableCellElement> & { children?: React.ReactNode }) => (
      <td {...td}>
        <Skeleton 行={1} 静默 className="list-skel" />
      </td>
    ),
  },
};
