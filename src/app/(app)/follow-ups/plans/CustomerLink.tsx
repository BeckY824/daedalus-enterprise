"use client";

import { useContext } from "react";
import { RowLink } from "@/components/ui";
import { 抽屉里, 记沟通链接 } from "@/lib/drawer-return";

const 客户名样式 = { minWidth: 0, overflowWrap: "anywhere" } as const;

/** 抽屉里点客户名直接带开「记沟通」框（T-1071）；整页照旧进客户页 */
export default function CustomerLink({ id, 事项键, children }: { id: string; 事项键: string; children: string }) {
  const 带开 = useContext(抽屉里) !== null;
  return <RowLink href={带开 ? 记沟通链接(id, 事项键) : `/customers/${id}`} style={客户名样式}>{children}</RowLink>;
}
