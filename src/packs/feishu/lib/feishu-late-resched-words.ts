/** T-1461：卡上「原来有一条」那一行的字、改成哪个时刻（纯函数，不碰库） */
import { 北京墙钟转时刻, 时刻转北京墙钟 } from "@/lib/project-core/time-fields";
import type { 改下一步标记 } from "@/lib/agent/plan-to-project";

/** 标 = 记下时那条下一步的项目、事、时刻（点改时照它核有没有被人动过）；变了 = 点改时发现它已经不是原样 */
export type 原有记 = { 客户: string; 标: 改下一步标记; 变了?: boolean; 因?: string };

/** 点「改成这个日子」写哪个时刻：卡上有钟点照卡上；只有日期的拼上原钟点（原来没钟点就只写日期） */
export function 改成时刻(卡上: string, 原时: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(卡上)) return 卡上;
  const 原钟 = 时刻转北京墙钟(原时)?.slice(11);
  return (原钟 && 原钟 !== "00:00" && 北京墙钟转时刻(`${卡上} ${原钟}`)?.toISOString()) || 卡上;
}
/** 月-日 钟点（北京时间）；只有日期或零点的不写钟点 */
const 短 = (值: string) => (/^\d{4}-\d{2}-\d{2}$/.test(值) ? 值.slice(5) : (时刻转北京墙钟(值)?.slice(5).replace(" 00:00", "") ?? ""));
export const 原有话 = (记: 原有记, 卡上: string): string =>
  记.变了 ? (记.因 ?? "原来那条已经变了") : `原来有一条：${[...(记.标.事 || "原来约的")].slice(0, 40).join("")} ${短(记.标.时)}（改成 ${短(改成时刻(卡上, 记.标.时))}）`;
