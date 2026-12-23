"use client";
/** 客户列表勾了几位再导出（T-0842）：只导勾选的，按钮、悬停说明、导完那句都按勾选的写；没勾选照旧导整个筛选结果 */
import { useEffect } from "react";

const 没勾: string[] = [];
/** 摆在批量条里：勾选在 DataList 手上，条在就把勾了谁报给页头「导出」；条收掉（取消、翻页清掉、藏起来）就报没勾 */
export function PickedReport({ ids, 报 }: { ids: string[]; 报: (ids: string[]) => void }) {
  useEffect(() => 报(ids), [ids, 报]);
  useEffect(() => () => 报(没勾), [报]);
  return null;
}

/**
 * 「导出」悬停说清导什么、导多少（设计语言 L-A · L-新4）：没勾选时直接按当前范围和筛选导全部，原来事先一个字不说。
 * 不加确认框（P-界面-40「能一次做完的不加确认」）；条数 = 列表上面的总数（同一份 filters，仅项目那一小块本来不进导出）
 * 有全选 = 这张表上有「选择全部 M 位」：它按能不能转让剔过人，导出也就不含他们，勾选时补一句
 */
export function 导出怎么说(勾了: number, 范围名: string | undefined, 筛了: boolean, 总数: number, 叫: string, 有全选: boolean) {
  if (勾了) return { 钮: `导出勾选的 ${勾了} 位`, 说明: `只导出勾选的 ${勾了} 位${叫}（含跟进记录）${有全选 ? "。「选择全部」不含不能转让的，要导整个筛选结果请先取消勾选" : ""}` };
  return { 钮: "导出", 说明: `按当前${[范围名 && `范围「${范围名}」`, 筛了 && "筛选"].filter(Boolean).join("和") || "条件"}导出 ${总数.toLocaleString("zh-CN")} 位${叫}（含跟进记录）` };
}

export function 导完话(r: { 客户: number; 跟进: number }, 勾了: number, 叫: string) {
  if (!勾了) return `已完整导出 ${r.客户} 位${叫}、${r.跟进} 条跟进，ZIP内附分批Excel和核对清单`;
  const 少 = 勾了 - r.客户;
  return `已导出勾选的 ${r.客户} 位${叫}、${r.跟进} 条跟进${少 > 0 ? `；另外 ${少} 位现在看不到或已不符合筛选，没有导出` : ""}`;
}
