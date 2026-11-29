import { 金额 } from "@/lib/currency";

/**
 * 操作记录展开明细的显示层（11-29）：键名含「金额」的数值按 金额() 显示（币种取明细里的「币种」；没有「币种」键就保留原数字，不猜 ¥），
 * 只改显示，存的 JSON 不动；非法 JSON 原样返回
 */
export function 明细文字(raw: string | null): string {
  if (!raw) return "";
  try {
    const o = JSON.parse(raw);
    const 币 = o && typeof o === "object" && typeof o.币种 === "string" ? o.币种 : null;
    if (!币) return JSON.stringify(o, null, 2);
    return JSON.stringify(o, (k, v) => (typeof v === "number" && k.includes("金额") ? 金额(v, 币) : v), 2);
  } catch {
    return raw;
  }
}
