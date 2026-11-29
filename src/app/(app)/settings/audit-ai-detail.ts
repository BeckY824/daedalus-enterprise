import { 项目画像项, 字典定义 } from "@/lib/enterprise/dict-kinds";
import { dayjs } from "@/lib/utils";

/**
 * 操作日志里 AI 确认 / 撤销（ai_apply / ai_undo）的中文明细：写入人、时间、每项「字段：旧 → 新」、状态，不露代码键名。
 * 认得的格式给文字行；认不得的（别的 AI 动作、读不出的）返回 null，由调用方照旧显示原始明细。
 */
const 项名 = (键: string): string => { const 项 = 项目画像项.find((x) => x.键 === 键); return 项 ? 字典定义[项.种类].名 : 键; };
const 文 = (v: unknown): string => { const a = Array.isArray(v) ? v.map(String).filter(Boolean) : v == null || v === "" ? [] : [String(v)]; return a.join("、") || "—"; };
const 时刻 = (iso: unknown, 缺: string): string => { const d = typeof iso === "string" ? dayjs(iso) : null; return d?.isValid() ? d.format("YYYY-MM-DD HH:mm") : 缺; };

export function AI明细行们(r: { action: string; at: string; userName: string; detail: string | null }): string[] | null {
  if ((r.action !== "ai_apply" && r.action !== "ai_undo") || !r.detail) return null;
  let d: Record<string, unknown> | null = null;
  try { d = JSON.parse(r.detail) as Record<string, unknown> | null; } catch { return null; }
  if (!d || typeof d !== "object") return null;
  if (r.action === "ai_apply") {
    const 画 = d["画像"] as { 写入?: { 键?: string; 旧?: unknown; 新?: unknown }[]; 可撤?: boolean } | undefined;
    if (!画 || !Array.isArray(画.写入)) return null;
    return [
      `写入人：${r.userName || "—"}　时间：${时刻(r.at, "—")}`,
      ...(d["对象"] ? [`项目：${String(d["对象"])}`] : []),
      ...画.写入.map((w) => `${项名(String(w.键 ?? ""))}：${文(w.旧)} → ${文(w.新)}`),
      `状态：已确认写入，${画.可撤 === false ? "这次写入已自动推进了节点，整次不能撤" : "可撤销 / 逐项退回"}`,
    ];
  }
  const 项们 = d["项们"];
  if (!Array.isArray(项们)) return null;
  const 没退 = Array.isArray(d["没退"]) ? (d["没退"] as { 名?: string }[]) : [];
  return [
    `撤销人：${String(d["撤销人名"] ?? r.userName ?? "—")}　时间：${时刻(d["撤销于"], 时刻(r.at, "—"))}`,
    ...(d["项目名"] ? [`项目：${String(d["项目名"])}`] : []),
    ...(项们 as { 键?: string; 名?: string; 从?: unknown; 退回?: unknown }[]).map((x) => `${x.名 || 项名(String(x.键 ?? ""))}：${文(x.从)} → ${文(x.退回)}（已退回）`),
    ...没退.map((x) => `${x.名 ?? ""}：写入后又改过，没有退回`),
    `状态：${d["方式"] === "逐项" ? "逐项退回" : "整次撤销"}`,
  ];
}
