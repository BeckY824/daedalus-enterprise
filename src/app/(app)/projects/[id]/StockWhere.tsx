/** 「已备货」灰着时旁边那句去哪办（服务端给，见 lib/project/finance-board/stock-pick.ts） */
export default function StockWhere({ 话 }: { 话?: string }) {
  return 话 ? <div className="stock-where">{话}</div> : null;
}
