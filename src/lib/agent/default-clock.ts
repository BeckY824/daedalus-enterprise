/** 只说了「今天」没说几点、默认 08:30 又已经过了：不填过去的时刻，空着让人补（T-1445 记沟通卡、T-1529 新线索卡）。时钟走参数 */
import { 解析下一步时间 } from "@/lib/project-core/next-step-time";
import { 时刻转北京墙钟 } from "@/lib/project-core/time-fields";

export const 默认已过话 = "08:30 今天已经过了，卡上下一步时间空着、让人补；回答里照实说，别说已定在 08:30。";

/** 模型替人补的默认钟点当没说 */
export const 去默认钟点 = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 40).replace(/[ T]08:30(:00)?$/, "") : "");

/** 给的时间里没带钟点（只有日期） */
const 没说钟点 = (s: string) => !!s && (!/\d{1,2}:\d{2}/.test(s) || /[ T]00:00(:00)?$/.test(s));

/** 给的 = 原样交来的串；收到 = 收成「YYYY-MM-DD HH:mm」的那个 */
export function 默认钟点已过(给的: unknown, 收到: string, 现在: Date): boolean {
  const s = typeof 给的 === "string" ? 给的.trim().slice(0, 40) : "";
  return 没说钟点(s) && 收到.slice(0, 10) === 时刻转北京墙钟(现在)!.slice(0, 10) && 解析下一步时间(收到)! <= 现在;
}

/** 新线索卡：日子按原话核完以后再判（nextAt 可能刚被改成今天） */
export function 空过期的下一步<T extends object>(卡: T, 给的: unknown, 现在: Date = new Date()): T {
  const at = (卡 as { nextAt?: string }).nextAt;
  return at && 默认钟点已过(去默认钟点(给的), at, 现在) ? { ...卡, nextAt: undefined, 要时间: true } : 卡;
}
