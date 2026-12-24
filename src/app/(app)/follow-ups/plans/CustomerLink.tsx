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

/** 无空格的长客户名（AlRashidTrading…FreeZoneAuthority）曾把后面两个标签挤出这一行、压住「逾期 N 天」，1024 宽整页横滚（10-19 排版闸门）：名字可断行 */
export const 客户名样式 = { minWidth: 0, overflowWrap: "anywhere" } as const;
