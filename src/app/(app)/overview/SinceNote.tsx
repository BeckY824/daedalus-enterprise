/**
 * 复盘页签顶部的一行小字（E-1372）：设了数据核算起始时间时，名单 / 卡片只列这天起建档的，提醒一句更早的去项目页看。
 * 一行省略号（不换行、不溢出，390 宽也一样）；没设不渲染。不用原生 title（整页守卫）。
 */
export default function 起算小字({ 日 }: { 日: string | null }) {
  if (!日) return null;
  return (
    <p className="muted" data-testid="since-note" style={{ margin: "0 0 8px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "100%" }}>
      只列 {日} 起建档的，更早的到项目页看
    </p>
  );
}
