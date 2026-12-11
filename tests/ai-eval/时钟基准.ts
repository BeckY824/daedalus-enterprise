/**
 * 评测集的时钟基准：取当下再归一化到本地当天 0 点，测试里用 vi.setSystemTime(基准) 钉住；
 * 题里的日期一律按「基准 + N 天」推算，不写任何具体年月日。
 */
const 补零 = (n: number) => String(n).padStart(2, "0");

export const 基准 = (() => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
})();

/** 基准 + 偏移天 的日历日串 YYYY-MM-DD（本地） */
export function 日串(偏移天: number): string {
  const d = new Date(基准.getFullYear(), 基准.getMonth(), 基准.getDate() + 偏移天);
  return `${d.getFullYear()}-${补零(d.getMonth() + 1)}-${补零(d.getDate())}`;
}
