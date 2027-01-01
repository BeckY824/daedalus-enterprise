import { beijingDay } from "@/lib/business-clock";
import type { 对话概要 } from "@/actions/chat-threads";

export type 组名 = "今天" | "本周" | "更早";

/** YYYY-MM-DD 往前推 n 天（纯日历算术，不碰本机时区） */
function 前推(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - n)).toISOString().slice(0, 10);
}

/** 这一天是周几，周一 = 0 … 周日 = 6 */
function 周几(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

/**
 * 今天 / 本周（不含今天，周一起算）/ 更早，按北京日历日比，不算「过去 24 小时」：
 * 早上问的那条到了晚上仍然在「今天」。now 由调用方给（测试注入固定时钟）。空组照样返回，由界面决定藏不藏。
 */
export function 对话分组(rows: 对话概要[], now: Date): [组名, 对话概要[]][] {
  const 今 = beijingDay(now);
  const 周起 = 前推(今, 周几(今));
  const out: Record<组名, 对话概要[]> = { 今天: [], 本周: [], 更早: [] };
  for (const r of rows) {
    const d = beijingDay(new Date(r.lastAskedAt));
    out[d >= 今 ? "今天" : d >= 周起 ? "本周" : "更早"].push(r);
  }
  return [["今天", out.今天], ["本周", out.本周], ["更早", out.更早]];
}
