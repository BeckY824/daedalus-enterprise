import { dayjs } from "@/lib/utils";
import { 金额, 币种名 } from "@/lib/currency";

/**
 * 操作记录展开明细的显示层（11-29）：把存的 JSON 写成白话行，客户看不到花括号、引号、逗号、true/false、内部 id。
 *   - 对象：一键一行「键：值」；数组用「、」连；嵌套对象内联成「键：值，键：值」
 *   - 英文键名走映射表（amount→金额 等）；金额键（含「金额」或 amount）的数值按 金额() 显示，币种取明细里的 币种 / currency
 *   - 键名以 id / Id / ids 结尾且值是 cuid（或 cuid 数组）整行隐藏；全是 cuid 的数组只显示「N 个」；其他数组超 5 个显示前 5 个 +「等 N 个」
 *   - 数组元素是对象只显示「N 条」；布尔 是 / 否；空值「—」；ISO 时间转 YYYY-MM-DD（零点）或 YYYY-MM-DD HH:mm
 *   - 顶层是数组：每个元素一行；空对象 / 空数组「—」；不是 JSON 的原文照旧
 * 只改显示，存的 JSON 不动
 */
const 键名: Record<string, string> = {
  amount: "金额", currency: "币种", signedAt: "签约时间", month: "月份", counted: "计入统计", force: "强制",
  kind: "类型", line: "业务线", from: "从", to: "到", way: "方式", revertTo: "改回到",
};
const CUID = /^c[a-z0-9]{20,}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T/;
const 是金额键 = (k: string) => k.includes("金额") || k === "amount";
const 是id键 = (k: string) => /(id|Id|ids|Ids)$/.test(k);
const 是cuid值 = (v: unknown) => (typeof v === "string" && CUID.test(v)) || (Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === "string" && CUID.test(x)));

function 标量(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "是" : "否";
  if (typeof v === "string" && ISO.test(v)) {
    const d = dayjs(v);
    if (!d.isValid()) return v;
    return d.format("HH:mm:ss") === "00:00:00" ? d.format("YYYY-MM-DD") : d.format("YYYY-MM-DD HH:mm");
  }
  return null;
}

function 值(k: string, v: unknown, 币: string | null): string {
  const s = 标量(v);
  if (s !== null) return s;
  if (typeof v === "number" && 币 && 是金额键(k)) return 金额(v, 币);
  if (Array.isArray(v)) {
    if (!v.length) return "—";
    if (v.some((x) => x !== null && typeof x === "object")) return `${v.length} 条`;
    if (v.every((x) => typeof x === "string" && CUID.test(x))) return `${v.length} 个`;
    const 项 = v.slice(0, 5).map((x) => 值(k, x, 币)).join("、");
    return v.length > 5 ? `${项} 等 ${v.length} 个` : 项;
  }
  if (typeof v === "object") return 对象行(v as Record<string, unknown>).join("，") || "—";
  return String(v);
}

function 对象行(o: Record<string, unknown>): string[] {
  const 币raw = o.币种 ?? o.currency;
  const 币 = typeof 币raw === "string" ? 币raw : null;
  const 有金额 = Object.entries(o).some(([k, v]) => 是金额键(k) && typeof v === "number");
  const 行: string[] = [];
  for (const [k, v] of Object.entries(o)) {
    if (是id键(k) && 是cuid值(v)) continue;
    if (k === "卡号" || k === "撤" || k === "删除只是申请") continue; // 重开对话认卡用的（ai-card-reopen.ts）
    if (k === "卡" && typeof v === "string") continue; // AI 建议卡的内部编号（对账找原卡用），不是给人看的
    if (k === "带出下一步") continue; // 删沟通时给程序认的指纹（follow-next-step.ts），不是给人看的
    if (币 && 有金额 && (k === "币种" || k === "currency")) continue;
    const 名 = 键名[k] ?? k;
    const 显 = (k === "币种" || k === "currency") && typeof v === "string" && v ? 币种名(v) : 值(k, v, 币);
    行.push(`${名}：${显}`);
  }
  return 行;
}

export function 明细文字(raw: string | null): string {
  if (!raw) return "";
  let o: unknown;
  try {
    o = JSON.parse(raw);
  } catch {
    return raw;
  }
  if (typeof o === "string") return o;
  if (o === null || typeof o !== "object") return raw;
  if (Array.isArray(o)) return o.length ? o.map((x) => 值("", x, null)).join("\n") : "—";
  const 行 = 对象行(o as Record<string, unknown>);
  return 行.length ? 行.join("\n") : "—";
}
