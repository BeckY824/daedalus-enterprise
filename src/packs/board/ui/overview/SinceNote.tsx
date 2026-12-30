/**
 * 复盘页签顶部的一行小字（E-1372）：设了数据核算起始时间时，名单 / 卡片只列这天起建档的，提醒一句更早的去项目页看。
 * 一行省略号（不换行、不溢出，390 宽也一样）；没设不渲染。不用原生 title（整页守卫）。
 */
export default function 起算小字({ 日, 去 = "项目页" }: { 日: string | null; 去?: string }) {
  if (!日) return null;
  return (
    <p className="muted since-note" data-testid="since-note">
      只列 {日} 起建档的，更早的到{去}看
    </p>
  );
}
