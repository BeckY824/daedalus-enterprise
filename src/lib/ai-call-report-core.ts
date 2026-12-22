/** AI 调用明细汇总的纯函数（scripts/ai-call-report.ts 用，测试直接用）：不碰数据库、不读钟 */
import { beijingDay } from "./business-clock";

export type 明细行 = { at: number | string | Date; 功能: string; detail: string | null };
export type 汇总格 = { 次数: number; 输入: number; 输出: number; 估次数: number };
export type 汇总 = { 合计: 汇总格; 按天: Record<string, 汇总格>; 按功能: Record<string, 汇总格>; 按模型: Record<string, 汇总格> };

const 空 = (): 汇总格 => ({ 次数: 0, 输入: 0, 输出: 0, 估次数: 0 });
const 加 = (g: 汇总格, 输入: number, 输出: number, 估: boolean) => {
  g.次数 += 1; g.输入 += 输入; g.输出 += 输出; if (估) g.估次数 += 1;
};
const 取 = (m: Record<string, 汇总格>, k: string) => (m[k] ??= 空());

/** 北京日：YYYY-MM-DD */
export const 北京日 = (ms: number): string => beijingDay(new Date(ms));

export function 汇总调用明细(行们: readonly 明细行[], 起ms: number, 止ms: number): 汇总 {
  const out: 汇总 = { 合计: 空(), 按天: {}, 按功能: {}, 按模型: {} };
  for (const r of 行们) {
    const ms = r.at instanceof Date ? r.at.getTime() : typeof r.at === "number" ? r.at : Date.parse(r.at);
    if (!Number.isFinite(ms) || ms < 起ms || ms >= 止ms) continue;
    let d: { 模型?: unknown; 输入?: unknown; 输出?: unknown; 估?: unknown; 整轮?: unknown };
    try { d = JSON.parse(r.detail ?? "{}") ?? {}; } catch { continue; }
    if (d.整轮 === true) continue; // runAgent 整轮失败补的那行不是一次模型调用（T-0651）：次数和 token 不算，在 汇总结果 里数
    const 入 = Number(d.输入) || 0, 出 = Number(d.输出) || 0, 估 = d.估 === true;
    for (const g of [out.合计, 取(out.按天, 北京日(ms)), 取(out.按功能, r.功能 || "（空）"), 取(out.按模型, String(d.模型 || "（空）"))]) 加(g, 入, 出, 估);
  }
  return out;
}

export function 打印汇总(s: 汇总): string {
  const 行 = (名: string, g: 汇总格) => `${名.padEnd(24)}次数 ${String(g.次数).padStart(6)}  输入 ${String(g.输入).padStart(10)}  输出 ${String(g.输出).padStart(10)}  其中估算 ${g.估次数} 次`;
  const 段 = (标题: string, m: Record<string, 汇总格>) => [`\n== ${标题} ==`, ...Object.keys(m).sort().map((k) => 行(k, m[k]))];
  return [行("合计", s.合计), ...段("按天（北京时间）", s.按天), ...段("按功能", s.按功能), ...段("按模型", s.按模型)].join("\n");
}

/** 结果分布（T-0651）：按功能 × 结果数行数；老行没有 结果，按「成功」算；整轮失败补的行记在「整轮本地出错」 */
export function 汇总结果(行们: readonly 明细行[], 起ms: number, 止ms: number): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (const r of 行们) {
    const ms = r.at instanceof Date ? r.at.getTime() : typeof r.at === "number" ? r.at : Date.parse(r.at);
    if (!Number.isFinite(ms) || ms < 起ms || ms >= 止ms) continue;
    let d: { 结果?: unknown; 整轮?: unknown };
    try { d = JSON.parse(r.detail ?? "{}") ?? {}; } catch { continue; }
    const 果 = d.整轮 === true ? "整轮本地出错" : typeof d.结果 === "string" && d.结果 ? d.结果 : "成功";
    const 格 = (out[r.功能 || "（空）"] ??= {});
    格[果] = (格[果] ?? 0) + 1;
  }
  return out;
}

export function 打印结果(m: Record<string, Record<string, number>>): string {
  const 行们 = Object.keys(m).sort().map((k) => `${k.padEnd(24)}${Object.entries(m[k]).sort(([a], [b]) => a.localeCompare(b)).map(([果, n]) => `${果} ${n}`).join("  ")}`);
  return ["\n== 按功能的调用结果（失败数看这里）==", ...行们].join("\n");
}
