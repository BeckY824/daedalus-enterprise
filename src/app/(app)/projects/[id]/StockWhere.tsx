import { 不填项 } from "@/lib/enterprise/dict-kinds";

/** 备货状态下拉的可选项和清空叉；只能补「已备货」的（T-1756）「不填」灰着、没有叉：选了服务端会拒 */
export const 备货下拉 = <T,>(选项: readonly T[], 只能补?: boolean) => ({ allowClear: !只能补, options: [只能补 ? { ...不填项, disabled: true } : 不填项, ...选项] });

/** 「已备货」灰着时旁边那句去哪办（服务端给，见 lib/project/finance-board/stock-pick.ts） */
export default function StockWhere({ 话 }: { 话?: string }) {
  return 话 ? <div className="stock-where">{话}</div> : null;
}
