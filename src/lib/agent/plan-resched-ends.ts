/** 改期卡「从哪天改到哪天」的两头：网页卡和飞书卡同一个写法 */
import { 时刻转北京墙钟 } from "@/lib/project-core/time-fields";

/** 从哪天改到哪天；同一天同一钟点（或卡上只给了日期）= 不算改期，回 null */
export function 改期两头(原ISO: string, plannedAt: string): [string, string] | null {
  const 原 = 时刻转北京墙钟(new Date(原ISO));
  const 只日期 = /^\d{4}-\d{2}-\d{2}$/.test(plannedAt);
  const 刻 = new Date(plannedAt);
  const 新 = 只日期 ? plannedAt : Number.isNaN(刻.getTime()) ? null : 时刻转北京墙钟(刻);
  if (!原 || !新) return null;
  if (原.slice(0, 10) === 新.slice(0, 10)) return 只日期 || 原 === 新 ? null : [`${原.slice(5, 10)} ${原.slice(11)}`, 新.slice(11)];
  const 短 = (x: string) => (原.slice(0, 4) === 新.slice(0, 4) ? x.slice(5, 10) : x.slice(0, 10));
  return [短(原), 短(新)];
}
