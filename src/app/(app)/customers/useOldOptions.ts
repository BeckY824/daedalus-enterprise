"use client";
/**
 * 客户列表「客户状态」「客户类型」筛选里停用或改名前的字（T-1504）：点开下拉才取，不放进首屏（查询条数钉在 tests/ent-customer-list-queries.test.ts）。
 * 取过不再取；没取到下次点开再试
 */
import { useCallback, useRef, useState } from "react";
import type { 停用筛选 } from "@/lib/enterprise/old-options";

export function useOldOptions(): { 停用筛选项: 停用筛选; 取停用: () => Promise<停用筛选 | null> } {
  const [停用筛选项, set项] = useState<停用筛选>({ custStatus: [], customerType: [] });
  const 取 = useRef<Promise<停用筛选 | null> | null>(null);
  const 取停用 = useCallback(() => (取.current ??= import("@/actions/customer-board-actions").then((m) => m.客户停用筛选项()).then(
    (r) => { set项(r); return r; },
    () => { 取.current = null; return null; },
  )), []);
  return { 停用筛选项, 取停用 };
}
