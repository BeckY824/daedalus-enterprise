import { 全角转半角 } from "@/lib/fullwidth";

/** 钱、百分数都留两位小数 */
export function 两位(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** 0–100、最多两位小数的百分数；不合规矩返回一句人话 */
export function 百分数问题(v: unknown, 叫法: string): string | null {
  if (typeof v !== "number" || !Number.isFinite(v)) return `${叫法}要填一个数`;
  if (v < 0 || v > 100) return `${叫法}要在 0% 到 100% 之间`;
  if (Math.abs(v * 100 - Math.round(v * 100)) > 1e-6) return `${叫法}最多两位小数`;
  return null;
}

/**
 * 提成比例框里的一格（T-0745）：数 = 认得出又合规矩；null = 真的留空；字符串 = 填错了的原文，原样留在框里，不替人改数、也不当成清空。
 * 带字符串的草稿不许交上去（保存灰掉）
 */
export type 比例格 = number | null | string;

/** 认得出的数：全角先转半角（T-0749，和金额框同一个函数）；可带末尾的 %、用中文句号当小数点；别的字（汉字、逗号、1e2）都不认 */
function 认数(原文: string): string | null {
  const s = 全角转半角(原文.trim()).replace(/\s*%$/, "").replace("。", ".");
  return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(s) ? s : null;
}

const 数问题 = (n: number, 叫法: string, 整: boolean) => (整 && n >= 0 && n <= 100 && !Number.isInteger(n) ? `${叫法}要填整数` : 百分数问题(n, 叫法));

/** 框里的字哪里不对；留空不算错（能不能空由各张卡自己定）。整 = 只收整数 */
export function 比例格问题(v: 比例格, 叫法 = "", 整 = false): string | null {
  if (v === null) return null;
  if (typeof v === "number") return 数问题(v, 叫法, 整);
  const s = 认数(v);
  if (s === null) return `${叫法}要填一个数`;
  // 小数位按字数，不按浮点误差：5.000000001 也是超过两位，不悄悄抹掉
  return 数问题(Number(s), 叫法, 整) ?? (/\.\d\d\d*[1-9]/.test(s) ? `${叫法}最多两位小数` : null);
}

/** 框里敲的字 → 这一格的值 */
export function 读比例格(原文: string, 整 = false): 比例格 {
  if (!原文.trim()) return null;
  return 比例格问题(原文, "", 整) ? 原文 : 两位(Number(认数(原文)));
}

/** 这一格平时（没在敲）显示的字：错的原样，对的两位小数（整 = 不带小数） */
export function 比例格字(v: 比例格, 整 = false): string {
  return typeof v === "number" ? v.toFixed(整 ? 0 : 2) : v ?? "";
}
