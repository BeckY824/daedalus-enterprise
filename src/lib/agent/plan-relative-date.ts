/** 相对日期解析（纯函数，客户端 / 服务端共用，不碰 prisma）：T-0563 联动 D */
import { 时刻转北京墙钟 } from "@/lib/project/time-fields";

/** 「今天 / 明天 / 后天 / 周三 / 下周三 / 下下周一」→ 北京日（YYYY-MM-DD）；认不出 = null。现在注入，日界按北京（D15）。「周X」= 本周（周一为一周之始）的那天 */
export function 解析相对日期(话: string, 现在: Date): string | null {
  const 今 = 时刻转北京墙钟(现在)!.slice(0, 10);
  const 日数 = Date.UTC(+今.slice(0, 4), +今.slice(5, 7) - 1, +今.slice(8, 10)) / 86_400_000;
  const 周几 = new Date(日数 * 86_400_000).getUTCDay(); // 0 = 周日
  const 周序 = (周几 + 6) % 7; // 周一 = 0
  const 写 = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10);
  const s = (话 ?? "").trim();
  if (s === "今天") return 今;
  if (s === "明天") return 写(日数 + 1);
  if (s === "后天") return 写(日数 + 2);
  const m = /^(下{0,2})(?:周|星期|礼拜)([一二三四五六日天])$/.exec(s);
  if (!m) return null;
  const 目标 = "一二三四五六日天".indexOf(m[2]) % 7;
  return 写(日数 - 周序 + m[1].length * 7 + 目标);
}
