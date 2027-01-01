/** 相对日期解析（纯函数，客户端 / 服务端共用，不碰 prisma）：T-0563 联动 D */
import { 时刻转北京墙钟 } from "@/lib/project-core/time-fields";

/** 「今天 / 明天 / 后天 / 周三 / 下周三 / 下下周一」→ 北京日（YYYY-MM-DD）；认不出 = null。现在注入，日界按北京（D15）。「周X / 本周X」= 本周（周一为一周之始）的那天，本周那天已过（含「本周一」在周三说）则顺延到下周同一天；「下周X」「下下周X」不顺延 */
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
  const m = /^(本|这|下{0,2})(?:周|星期|礼拜)([一二三四五六日天])$/.exec(s);
  if (!m) return null;
  const 目标 = "一二三四五六日".indexOf(m[2] === "天" ? "日" : m[2]);
  const 本周说法 = m[1] === "本" || m[1] === "这";
  const 前缀 = 本周说法 ? 0 : m[1].length;
  // 「周X / 本周X / 这周X」没说下周：本周还没过（含今天）用本周，已过顺延到下周；「下周X」「下下周X」不变
  const 顺延 = 前缀 === 0 && 目标 < 周序 ? 1 : 0;
  return 写(日数 - 周序 + (前缀 + 顺延) * 7 + 目标);
}
