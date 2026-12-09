/**
 * AI 有效性三信号里的两个最小埋点（T-0209 / 11.5 E）：
 *   采纳 = 人确认写入 AI 建议卡：已有，apply.ts 落库后记的 ai_apply（撤销另记 ai_undo），这里不再重复记
 *   有用 = 卡上点「有用 / 没用」：记 ai_helpful，entityId = 卡种类，detail 只带 {有用: boolean}
 * 存在操作日志里（和 ai_use / ai_apply 同一张表），不加表、不要迁移；内容、客户名一律不记。
 * 「下文」（采纳后 N 天内客户有没有后续动作）只写了方案，没做，见 PR 正文。
 */
import { recordAudit, type Actor } from "./audit";

/** 卡种类只收小写字母 / 下划线，防止客户端往日志里写任意字符串 */
export const 是卡种类 = (v: unknown): v is string => typeof v === "string" && /^[a-z][a-z_]{1,39}$/.test(v);

export async function 记有用(user: Actor, kind: unknown, 有用: unknown): Promise<boolean> {
  if (!是卡种类(kind) || typeof 有用 !== "boolean") return false;
  await recordAudit({ user, action: "ai_helpful", entity: "Ai", entityId: kind, summary: `AI 建议卡反馈：${有用 ? "有用" : "没用"}`, detail: { 有用 } });
  return true;
}

export type 信号行 = { action: string; entityId: string | null; detail?: string | null };
/** 把操作日志行汇成「采纳数 / 有用数 / 没用数」，按卡种类分；给后面做报表用，纯函数 */
export function 汇总信号(rows: 信号行[]): Record<string, { 采纳: number; 有用: number; 没用: number }> {
  const out: Record<string, { 采纳: number; 有用: number; 没用: number }> = {};
  for (const r of rows) {
    if (r.action !== "ai_apply" && r.action !== "ai_helpful") continue;
    const k = r.entityId ?? "other";
    const o = (out[k] ??= { 采纳: 0, 有用: 0, 没用: 0 });
    if (r.action === "ai_apply") o.采纳++;
    else if (r.action === "ai_helpful") {
      try { (JSON.parse(r.detail ?? "{}") as { 有用?: unknown }).有用 === true ? o.有用++ : o.没用++; } catch { o.没用++; }
    }
  }
  return out;
}
