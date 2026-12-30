/**
 * X³ 题库的时钟基准：固定落在周三（「周五前」在后面、「下周三」「下周五」每次推法一样），不随跑分当天是周几变题。
 * 取今天起最近的那个周三（往后找，库里按真实时间生成的建档时间才不会晚于钉住的「现在」），不写任何具体日期。
 * 环境变量 X3_DAY（年-月-日）：离线重判旧原文时，按那次跑分的当天算。
 */
const 补零 = (n: number) => String(n).padStart(2, "0");
const 固定周几 = 3;

export const 基准 = (() => {
  if (process.env.X3_DAY) { const [y, m, d] = process.env.X3_DAY.split("-").map(Number); return new Date(y, m - 1, d); }
  const 今 = new Date();
  return new Date(今.getFullYear(), 今.getMonth(), 今.getDate() + ((固定周几 - 今.getDay() + 7) % 7));
})();

/** 基准 + 偏移天 的日历日串 YYYY-MM-DD（本地） */
export function 日串(偏移天: number): string {
  const d = new Date(基准.getFullYear(), 基准.getMonth(), 基准.getDate() + 偏移天);
  return `${d.getFullYear()}-${补零(d.getMonth() + 1)}-${补零(d.getDate())}`;
}
