"use client";

import { useContext } from "react";
import { 抽屉里, 记沟通链接 } from "@/lib/drawer-return";

/** 抽屉里点客户名直接带开「记沟通」框（T-1071）；整页照旧进客户页 */
export function useCustomerHref(): (id: string, 事项键: string) => string {
  const 带开 = useContext(抽屉里) !== null;
  return (id, 事项键) => (带开 ? 记沟通链接(id, 事项键) : `/customers/${id}`);
}
