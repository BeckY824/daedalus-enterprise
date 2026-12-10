/**
 * AI 有效性三信号里的两个最小埋点（T-0209 / 11.5 E）：
 *   采纳 = 人确认写入 AI 建议卡：已有，apply.ts 落库后记的 ai_apply（撤销另记 ai_undo），这里不再重复记
 *   有用 = 卡上点「有用 / 没用」：记 ai_helpful，entityId = 卡种类，detail 只带 {有用: boolean, 卡: 卡标识}；同人同卡只一条
 * 存在操作日志里（和 ai_use / ai_apply 同一张表），不加表、不要迁移；内容、客户名一律不记。
 * 「下文」（采纳后 N 天内客户有没有后续动作）只写了方案，没做，见 PR 正文。
 */
import { createHash } from "node:crypto";
import { prisma } from "./prisma";
import { recordAudit, type Actor } from "./audit";

/** 卡种类只收小写字母 / 下划线，防止客户端往日志里写任意字符串 */
export const 是卡种类 = (v: unknown): v is string => typeof v === "string" && /^[a-z][a-z_]{1,39}$/.test(v);

/** 卡标识（Proposal.id，如「add_followup-1-客户号」「create_customer-0-new:1a2b3c4d」）：只收 ASCII 安全字符、限长，防止往日志里塞任意内容 */
export const 是卡标识 = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_:.\-]{1,80}$/.test(v);

/** 客户还没有 id（新客户卡）时的卡标识尾巴：`new:` + 名字的短哈希，只含 ASCII，同名同哈希；名字含括号 / 空格 / 中文都能过 {@link 是卡标识} */
export function 新客户卡尾(名字: string): string {
  return `new:${createHash("sha1").update(名字).digest("hex").slice(0, 8)}`;
}

/**
 * 「人 + 卡」只记一条：同一个人对同一张卡（kind + 卡标识）再点，改成最新选择（刷新页面、直接调接口都不会重复计）。
 * 查重走操作日志：userId + action + entityId(kind) 命中后按 detail 里的「卡」比对；不新建表，数据量小（每人每卡至多一条）可接受。
 * 并发同时两次点可能各插一条（无唯一约束），汇总时同卡取一条的口径不依赖它，概率极低，接受。
 * entityId 仍是卡种类，和 ai_apply 的 entityId 同一种取值；ai_apply 的 detail 也带「卡」，两边按 kind + 卡对得上。
 */
export async function 记有用(user: Actor, kind: unknown, 有用: unknown, 卡: unknown, 现在: Date = new Date()): Promise<boolean> {
  if (!是卡种类(kind) || typeof 有用 !== "boolean" || !是卡标识(卡)) return false;
  const detail = JSON.stringify({ 有用, 卡 });
  const summary = `AI 建议卡反馈：${有用 ? "有用" : "没用"}`;
  const 已有 = await prisma.auditLog.findFirst({
    where: { userId: user.id, action: "ai_helpful", entityId: kind, detail: { contains: `"卡":${JSON.stringify(卡)}` } },
    orderBy: { at: "desc" },
    select: { id: true },
  });
  if (已有) {
    await prisma.auditLog.update({ where: { id: 已有.id }, data: { detail, summary, at: 现在 } });
    return true;
  }
  await recordAudit({ user, action: "ai_helpful", entity: "Ai", entityId: kind, summary, detail: { 有用, 卡 } });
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
      // detail 解析不了、或「有用」不是布尔：跳过，不算「没用」
      let v: unknown;
      try { v = (JSON.parse(r.detail ?? "") as { 有用?: unknown } | null)?.有用; } catch { continue; }
      if (v === true) o.有用++; else if (v === false) o.没用++;
    }
  }
  return out;
}
