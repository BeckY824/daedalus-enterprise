/** 原话没说几点、时间是代填的：卡上写明（T-1515）。网页卡和飞书卡共用；人改过时间、并成改期卡、旧卡没标记 = 不写 */
import { 时刻转北京墙钟 } from "@/lib/project-core/time-fields";

export function 钟点注(卡: { plannedAt: string; 默认钟点?: string; 改下一步?: unknown }): string {
  const { 默认钟点: 钟, plannedAt, 改下一步 } = 卡;
  return 钟 && !改下一步 && 时刻转北京墙钟(plannedAt)?.slice(11) === 钟 ? `没说几点，先按 ${钟}，可以改` : "";
}
