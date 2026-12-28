/** 收模型交的金额，从 proposals.ts 搬出 */
import { 认金额 } from "@/lib/money-input";

/** 金额：给了就必须是非负数字；没给记 0，让人在卡片上补。模型交的字串用 认金额 认（和金额框、导入同一个：「¥19,800」「3万」「3w」都认，「约5万」拒） */
export function 收金额(v: unknown): number | null {
  if (v === undefined || v === null || String(v).trim() === "") return 0;
  const n = typeof v === "number" ? v : 认金额(String(v));
  if (n === null || !Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
}
