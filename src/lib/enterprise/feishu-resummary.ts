/**
 * 「再总结一次」（253-2）：飞书转来的聊天当时没总结出来（正文 = 「没总结出来，聊天原文见附件」）时，卡片和「飞书消息」页各给一个按钮重出。
 * - 已写入的：重出后走现有「改正文」的版本闸门（saveFollowUp 带 updatedAt 版本；正文已被人改过 = 不盖）；
 * - 还没写入的（待挑）：只换草稿里的总结和卡上的正文；
 * - 连点只跑一次（同一条在跑时再点直接回「正在总结」）；AI 再失败说清楚、什么都不改。不看真实今天，模型可注入。
 */
import type { SessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { 出总结, 没总结话, type 总结依赖 } from "./feishu-summary";
import { 读卡片态, 存态, 去忙, 画卡, 更新卡, type 发卡依赖 } from "./feishu-card-flow";

export type 再总结依赖 = { 总结?: 总结依赖; 能改?: (f: { id: string; customerId: string; ownerId: string; createdAt: Date; type: string; title: string }) => Promise<string | null>; 改内容?: (跟进id: string, 新内容: string, 版本: string) => Promise<string | null>; 卡?: 发卡依赖; 总限毫秒?: number; /** 卡片点的：卡片态由调用方（持着忙锁）存，这里不碰卡 */ 不改卡?: boolean };
export type 再总结结果 = { ok: true; message: string; 总结: string } | { ok: false; error: string };

export const 在总结话 = "正在总结，请稍等几秒，不用重复点";
export const 再失败话 = "AI 这次还是没总结出来，什么都没改；聊天原文仍在附件里，可稍后再点一次";
export const 被改过话 = "这条跟进的正文已经不是「没总结出来」（可能被人改过），没有覆盖";

const 在跑 = new Set<string>();

export async function 再总结一次(me: SessionUser, 入站id: string, 依赖: 再总结依赖 = {}, 现在: () => Date = () => new Date()): Promise<再总结结果> {
  if (在跑.has(入站id)) return { ok: false, error: 在总结话 };
  在跑.add(入站id);
  try {
    return await 跑(me, 入站id, 依赖, 现在);
  } finally {
    在跑.delete(入站id);
  }
}

async function 跑(me: SessionUser, 入站id: string, 依赖: 再总结依赖, 现在: () => Date): Promise<再总结结果> {
  const 行 = await prisma.inboundCommunicationIngest.findUnique({ where: { id: 入站id }, select: { status: true, followUpId: true, draftJson: true, senderExternalId: true } });
  if (!行) return { ok: false, error: "没有这条消息" };
  const 草 = (() => { try { return JSON.parse(行.draftJson ?? "null") as { 文?: unknown; 总结?: unknown; 卡?: { kind?: string; content?: string } | null } | null; } catch { return null; } })();
  const 原文 = typeof 草?.文 === "string" ? 草.文 : "";
  if (!原文.trim()) return { ok: false, error: "这条没有保存聊天原文，没法再总结，请到系统里改" };
  const 写了 = 行.status === "confirmed" && !!行.followUpId;
  if (!写了 && 行.status !== "draft") return { ok: false, error: "这条消息已经处理过了，不能再总结" };
  const 现正文 = 写了 ? (await prisma.followUp.findUnique({ where: { id: 行.followUpId! } })) : null;
  if (写了 && (!现正文 || 现正文.deletedAt)) return { ok: false, error: "这条跟进已经不在了" };
  if (写了 ? 现正文!.content !== 没总结话 : 草?.总结 !== 没总结话) return { ok: false, error: 写了 ? 被改过话 : "这条已经有总结了" };
  if (写了) {
    const 挡 = await (依赖.能改 ?? (async (f) => { const { 真能改内容 } = await import("./feishu-card-action"); return 真能改内容(me, f, 现在()); }))(现正文!);
    if (挡) return { ok: false, error: 挡 };
  } else if (行.senderExternalId === null) return { ok: false, error: "只有发送人本人能再总结" };
  const 果 = await Promise.race([出总结(原文, 依赖.总结).catch(() => ({ 种: "失败" as const })), new Promise<null>((r) => setTimeout(() => r(null), 依赖.总限毫秒 ?? 60_000))]);
  if (!果 || 果.种 === "失败") return { ok: false, error: 再失败话 };
  if (果.种 === "未配") return { ok: false, error: "还没配 AI，没法总结" };
  const 总结 = 果.文;
  if (写了) {
    // 写前再核：AI 出总结这会儿正文被人改过 / 变过版本就不盖
    const 现 = await prisma.followUp.findUnique({ where: { id: 行.followUpId! } });
    if (!现 || 现.deletedAt || 现.content !== 没总结话) return { ok: false, error: 被改过话 };
    if (现.updatedAt.toISOString() !== 现正文!.updatedAt.toISOString()) return { ok: false, error: "这条跟进刚刚又变过，没有覆盖；请再点一次" };
    const 拒 = await (依赖.改内容 ?? (async (id, 文, 版本) => { const { 真改内容 } = await import("./feishu-card-action"); return 真改内容(me, id, 文, 版本); }))(行.followUpId!, 总结, 现.updatedAt.toISOString());
    if (拒) return { ok: false, error: 拒 };
  }
  await 落草稿(入站id, 总结, 写了, 依赖.不改卡 ? null : (依赖.卡 ?? {})).catch((e) => console.warn(`[feishu-resummary] 草稿 / 卡没同步 id=${入站id} ${e instanceof Error ? e.message : ""}`));
  return { ok: true, message: 写了 ? "已重新总结，正文已更新" : "已重新总结", 总结 };
}

/** 总结同步进草稿（页上不再显示按钮）和卡片态（要点 / 写入内容） */
async function 落草稿(入站id: string, 总结: string, 写了: boolean, 卡依赖: 发卡依赖 | null): Promise<void> {
  const 行 = await prisma.inboundCommunicationIngest.findUnique({ where: { id: 入站id }, select: { draftJson: true } });
  const j = JSON.parse(行?.draftJson ?? "{}") as Record<string, unknown> & { 卡?: { kind?: string; content?: string } | null };
  j.总结 = 总结;
  if (!写了 && j.卡?.kind === "add_followup") j.卡 = { ...j.卡, content: 总结 };
  await prisma.inboundCommunicationIngest.update({ where: { id: 入站id }, data: { draftJson: JSON.stringify(j) } });
  const 态 = 读卡片态(JSON.stringify(j));
  if (卡依赖 && 态 && !态.终) {
    const 新 = 去忙({ ...态, 要点: 总结, ...(写了 ? { 写入内容: 总结 } : {}) });
    await 存态(入站id, 新);
    await 更新卡(新, 画卡(新), 卡依赖);
  }
}
