import { 金额 } from "@/lib/currency";

/**
 * 操作记录展开明细的显示层（11-29）：把存的 JSON 写成白话行，客户看不到花括号、引号、逗号。
 *   - 对象：一键一行「键：值」；数组用「、」连；嵌套对象内联成「键：值，键：值」
 *   - 键名含「金额」的数值按 金额() 显示（币种取明细里的「币种」；没有「币种」键就保留原数字，不猜 ¥）
 *   - 顶层是数组：每个元素一行；空对象 / 空数组显示「—」；不是 JSON 的原文照旧
 * 只改显示，存的 JSON 不动
 */
function 值(k: string, v: unknown, 币: string | null): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "number" && 币 && k.includes("金额")) return 金额(v, 币);
  if (Array.isArray(v)) return v.length ? v.map((x) => 值(k, x, 币)).join("、") : "—";
  if (typeof v === "object") {
    const 项 = Object.entries(v as Record<string, unknown>).map(([kk, vv]) => `${kk}：${值(kk, vv, 币)}`);
    return 项.length ? 项.join("，") : "—";
  }
  return String(v);
}

export function 明细文字(raw: string | null): string {
  if (!raw) return "";
  let o: unknown;
  try {
    o = JSON.parse(raw);
  } catch {
    return raw;
  }
  if (o === null || typeof o !== "object") return raw;
  const 币 = !Array.isArray(o) && typeof (o as Record<string, unknown>).币种 === "string" ? ((o as Record<string, unknown>).币种 as string) : null;
  if (Array.isArray(o)) return o.length ? o.map((x) => 值("", x, null)).join("\n") : "—";
  const 行 = Object.entries(o as Record<string, unknown>).map(([k, v]) => `${k}：${值(k, v, 币)}`);
  return 行.length ? 行.join("\n") : "—";
}
