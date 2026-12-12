"use client";
import { useEffect, useMemo, useState } from "react";
import { 线们分布, type 标签分布 } from "@/lib/enterprise/direction-label";

/**
 * 1212A-70g：批量转让框要的「选中客户各标了哪条线」（TransferDialog 的 标签分布）。
 *   - 非企业版 = undefined（框和原来一样）
 *   - 选中的都在当前页上 = 页面行里的业务线直接数，不问服务端
 *   - 含页外的（跨页全选）= 页面不知道全部的线，打开时向服务端要一次各线条数；拿不到（报错 / 没给）= undefined，照旧都能选、由服务端拦
 * ids 为 null = 框没开，不取
 */
export function useTransferLabelDist(
  ids: readonly string[] | null,
  行们: readonly { id: string; colBizLine?: string | null }[],
  企业: boolean,
  取线数?: (ids: string[]) => Promise<标签分布>,
): 标签分布 | undefined {
  const 键 = ids ? ids.join(",") : null;
  const 本页 = useMemo(() => {
    if (!ids || !企业) return undefined;
    const 线 = new Map(行们.map((r) => [r.id, r.colBizLine] as const));
    return ids.every((id) => 线.has(id)) ? 线们分布(ids.map((id) => 线.get(id)), true) : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [键, 行们, 企业]);
  const [远, set远] = useState<{ 键: string; 分布: 标签分布 | undefined } | null>(null);
  useEffect(() => {
    if (!ids || !企业 || 本页 !== null || !取线数) return;
    let 还在 = true;
    const 此键 = ids.join(",");
    取线数([...ids]).then(
      (分布) => 还在 && set远({ 键: 此键, 分布 }),
      () => 还在 && set远({ 键: 此键, 分布: undefined }),
    );
    return () => { 还在 = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [键, 企业, 本页 === null, 取线数]);
  if (!ids || !企业) return undefined;
  if (本页 !== null) return 本页;
  return 远 && 远.键 === 键 ? 远.分布 : undefined;
}
