/**
 * 「再总结一次」（253-2）：飞书转来的聊天当时没总结出来（正文 = 「没总结出来，聊天原文见附件」）时，卡片和「飞书消息」页各给一个按钮重出。
 * - 已写入的：重出后走现有「改正文」的版本闸门（saveFollowUp 带 updatedAt 版本；正文已被人改过 = 不盖）；
 * - 还没写入的（待挑）：只换草稿里的总结和卡上的正文；
 * - 连点只跑一次（同一条在跑时再点直接回「正在总结」）；AI 再失败说清楚、什么都不改。不看真实今天，模型可注入。
 */
import { 读沟通原文 } from "@/lib/pack-read";
import type { SessionUser } from "@/lib/auth";
import { 包库 } from "@/lib/pack-db";
import { 出总结, 带我方, 没总结话, type 总结依赖 } from "@/packs/feishu/lib/feishu-summary";
import { 取本人判, 是本人的 } from "@/packs/feishu/lib/feishu-inbox";
import { 沟通现客户们 } from "@/lib/enterprise/pool-mask-restore";
import { 公海文字打码, 在公海的客户们 } from "@/lib/enterprise/phone-mask";
import { 读卡片态, 存态, 去忙, 画卡, 更新卡, type 发卡依赖, type 卡片态 } from "@/packs/feishu/lib/feishu-card-flow";

const prisma = 包库("飞书");

export type 再总结依赖 = { 总结?: 总结依赖; 能改?: (f: { id: string; customerId: string; ownerId: string; createdAt: Date; type: string; title: string }) => Promise<string | null>; 改内容?: (跟进id: string, 新内容: string, 版本: string) => Promise<string | null>; 卡?: 发卡依赖; 总限毫秒?: number; /** 卡片点的：卡片态由调用方（持着忙锁）存，这里不碰卡 */ 不改卡?: boolean };
export type 再总结结果 = { ok: true; message: string; 总结: string } | { ok: false; error: string };

export const 在总结话 = "正在总结，请稍等几秒，不用重复点";
export const 再失败话 = "AI 这次还是没总结出来，什么都没改；聊天原文仍在附件里，可稍后再点一次";
export const 正在写入话 = "这条正在写入，请稍后再点";
export const 被改过话 = "这条跟进的正文已经不是「没总结出来」（可能被人改过），没有覆盖";

/** 占位超过这么久当那个进程死了（总限 + 余量），放行 */
const 占位余量毫秒 = 30_000;

/** 库里占位（draftJson.总结中 = 开始的毫秒；跨进程，条件更新，同 占挂位）：占到回令牌（毫秒），别人刚占着回 null */
async function 占总结(入站id: string, 现: number, 时限: number): Promise<number | null | "无"> {
  for (let i = 0; i < 5; i++) {
    const 行 = await prisma.inboundCommunicationIngest.findUnique({ where: { id: 入站id }, select: { draftJson: true } });
    if (!行) return "无";
    let j: Record<string, unknown>;
    try { j = JSON.parse(行.draftJson ?? "{}") as Record<string, unknown>; } catch { return "无"; }
    if (typeof j.总结中 === "number" && 现 - j.总结中 < 时限) return null;
    j.总结中 = 现;
    if ((await prisma.inboundCommunicationIngest.updateMany({ where: { id: 入站id, draftJson: 行.draftJson }, data: { draftJson: JSON.stringify(j) } })).count === 1) return 现;
  }
  return null;
}
async function 放总结(入站id: string, 令牌: number): Promise<void> {
  for (let i = 0; i < 5; i++) {
    const 行 = await prisma.inboundCommunicationIngest.findUnique({ where: { id: 入站id }, select: { draftJson: true } });
    if (!行?.draftJson) return;
    let j: Record<string, unknown>;
    try { j = JSON.parse(行.draftJson) as Record<string, unknown>; } catch { return; }
    if (j.总结中 !== 令牌) return;
    delete j.总结中;
    if ((await prisma.inboundCommunicationIngest.updateMany({ where: { id: 入站id, draftJson: 行.draftJson }, data: { draftJson: JSON.stringify(j) } })).count === 1) return;
  }
}

export async function 再总结一次(me: SessionUser, 入站id: string, 依赖: 再总结依赖 = {}, 现在: () => Date = () => new Date()): Promise<再总结结果> {
  const 前 = await prisma.inboundCommunicationIngest.findUnique({ where: { id: 入站id }, select: { status: true, followUpId: true, senderExternalId: true, draftJson: true } });
  // 先认人：不是本人的点不到占位（不能让别人占住）
  if (!前 || !是本人的(前, await 取本人判(me.id), me.id)) return { ok: false, error: "没有这条消息" };
  const 令牌 = await 占总结(入站id, 现在().getTime(), (依赖.总限毫秒 ?? 60_000) + 占位余量毫秒);
  if (令牌 === "无") return { ok: false, error: "没有这条消息" };
  if (令牌 === null) return { ok: false, error: 在总结话 };
  try {
    return await 跑(me, 入站id, 依赖, 现在);
  } finally {
    await 放总结(入站id, 令牌).catch(() => {});
  }
}

/** 「飞书消息」页点的：带回页面的总结当首行显示，客户在公海就打码（同列表 筛可见）；库里、卡片里存的仍是原文，所以不在 再总结一次 里打 */
export async function 页上再总结(me: SessionUser, 入站id: string): Promise<再总结结果> {
  const r = await 再总结一次(me, 入站id);
  if (!r.ok) return r;
  const 行 = await prisma.inboundCommunicationIngest.findUnique({ where: { id: 入站id }, select: { customerId: true, followUpId: true } });
  const 客户id = (await 沟通现客户们([行?.followUpId ?? null])).get(行?.followUpId ?? "") ?? 行?.customerId;
  return { ...r, 总结: 公海文字打码(r.总结, !!客户id && (await 在公海的客户们([客户id])).has(客户id)) };
}

/** 已写入的这条跟进挂的客户：名 / 简称 / 联系人名（认两人聊天里谁是客户）；取不到就空 */
async function 客方名们(followUpId: string | null): Promise<string[]> {
  if (!followUpId) return [];
  try {
    const f = await 读沟通原文("飞书").followUp.findUnique({ where: { id: followUpId }, select: { customer: { select: { name: true, shortName: true, contacts: { where: { deletedAt: null }, select: { name: true }, take: 50 } } } } });
    const c = f?.customer;
    return c ? [c.name, c.shortName ?? "", ...c.contacts.map((x) => x.name)].filter(Boolean) : [];
  } catch { return []; }
}

async function 跑(me: SessionUser, 入站id: string, 依赖: 再总结依赖, 现在: () => Date): Promise<再总结结果> {
  const 行 = await prisma.inboundCommunicationIngest.findUnique({ where: { id: 入站id }, select: { status: true, followUpId: true, draftJson: true, senderExternalId: true } });
  // 已写入的和待挑的一样：只有发送人本人能再总结（管理员也不行），不是本人 = 当没有这条
  if (!行 || !是本人的(行, await 取本人判(me.id), me.id)) return { ok: false, error: "没有这条消息" };
  const 草 = (() => { try { return JSON.parse(行.draftJson ?? "null") as { 文?: unknown; 总结?: unknown; 卡?: { kind?: string; content?: string } | null } | null; } catch { return null; } })();
  const 原文 = typeof 草?.文 === "string" ? 草.文 : "";
  if (!原文.trim()) return { ok: false, error: "这条没有保存聊天原文，没法再总结，请到系统里改" };
  const 写了 = 行.status === "confirmed" && !!行.followUpId;
  if (!写了 && 行.status !== "draft") return { ok: false, error: "这条消息已经处理过了，不能再总结" };
  const 现正文 = 写了 ? (await 读沟通原文("飞书").followUp.findUnique({ where: { id: 行.followUpId! } })) : null;
  if (写了 && (!现正文 || 现正文.deletedAt)) return { ok: false, error: "这条跟进已经不在了" };
  if (写了 ? 现正文!.content !== 没总结话 : 草?.总结 !== 没总结话) return { ok: false, error: 写了 ? 被改过话 : "这条已经有总结了" };
  if (写了) {
    const 挡 = await (依赖.能改 ?? (async (f) => { const { 真能改内容 } = await import("@/packs/feishu/lib/feishu-card-perm"); return 真能改内容(me, f, 现在()); }))(现正文!);
    if (挡) return { ok: false, error: 挡 };
  } else if (行.senderExternalId === null) return { ok: false, error: "只有发送人本人能再总结" };
  const 写前态 = 写了;
  const 果 = await Promise.race([出总结(原文, 带我方(依赖.总结, me, await 客方名们(行.followUpId))).catch(() => ({ 种: "失败" as const })), new Promise<null>((r) => setTimeout(() => r(null), 依赖.总限毫秒 ?? 60_000))]);
  if (!果 || 果.种 === "失败") return { ok: false, error: 再失败话 };
  if (果.种 === "未配") return { ok: false, error: "还没配 AI，没法总结" };
  const 总结 = 果.文;
  // AI 回来后重读状态（模型这几十秒里，这条可能已被写成跟进 / 正在写入）
  const 回 = await prisma.inboundCommunicationIngest.findUnique({ where: { id: 入站id }, select: { status: true, followUpId: true } });
  if (!回) return { ok: false, error: "没有这条消息" };
  if (回.status === "processing") return { ok: false, error: 正在写入话 };
  const 现写了 = 回.status === "confirmed" && !!回.followUpId;
  if (!现写了 && 回.status !== "draft") return { ok: false, error: "这条消息已经处理过了，不能再总结" };
  if (现写了) {
    // 写前再核：AI 出总结这会儿正文被人改过 / 变过版本就不盖
    const 现 = await 读沟通原文("飞书").followUp.findUnique({ where: { id: 回.followUpId! } });
    if (!现 || 现.deletedAt || 现.content !== 没总结话) return { ok: false, error: 被改过话 };
    if (写前态 && 现正文 && 现.updatedAt.toISOString() !== 现正文.updatedAt.toISOString()) return { ok: false, error: "这条跟进刚刚又变过，没有覆盖；请再点一次" };
    if (!写前态) { const 挡 = await (依赖.能改 ?? (async (f) => { const { 真能改内容 } = await import("@/packs/feishu/lib/feishu-card-perm"); return 真能改内容(me, f, 现在()); }))(现); if (挡) return { ok: false, error: 挡 }; }
    const 拒 = await (依赖.改内容 ?? (async (id, 文, 版本) => { const { 真改内容 } = await import("@/packs/feishu/lib/feishu-card-action"); return 真改内容(me, id, 文, 版本); }))(回.followUpId!, 总结, 现.updatedAt.toISOString());
    if (拒) return { ok: false, error: 拒 };
  }
  const 落败 = await 落草稿(入站id, 总结, 现写了, 依赖.不改卡 ? null : (依赖.卡 ?? {})).catch((e) => { if (e instanceof Error && e.message === 正在写入话) return e; console.warn(`[feishu-resummary] 草稿 / 卡没同步 id=${入站id} ${e instanceof Error ? e.message : ""}`); });
  if (落败) return { ok: false, error: 正在写入话 };
  return { ok: true, message: 现写了 ? "已重新总结，正文已更新" : "已重新总结", 总结 };
}

/** 总结落进卡态（按模式）：已写入 = 要点 + 写入内容；选人 = 只换 AI要点（要点是没认出的原因，不动）；写前确认 = 要点 + AI要点。页面再总结与卡片「再总结」钮共用 */
export function 总结落态(态: 卡片态, 总结: string, 写了 = false): 卡片态 {
  if (写了 || 态.模式 === "已写入") return { ...态, 要点: 总结, 写入内容: 总结 };
  return 态.模式 === "选人" ? { ...态, AI要点: 总结 } : { ...态, 要点: 总结, AI要点: 总结 };
}

/** 总结同步进草稿（页上不再显示按钮）和卡片态（要点 / 写入内容） */
async function 落草稿(入站id: string, 总结: string, 写了: boolean, 卡依赖: 发卡依赖 | null): Promise<void> {
  // 条件更新（draftJson 还是读到的那份才成；失败重读重试，同 占挂位）：别处刚往里写的令不被整份盖掉
  let j: Record<string, unknown> & { 卡?: { kind?: string; content?: string } | null } | null = null;
  for (let i = 0; i < 5 && !j; i++) {
    const 行 = await prisma.inboundCommunicationIngest.findUnique({ where: { id: 入站id }, select: { draftJson: true } });
    if (!行) return;
    const 新 = JSON.parse(行.draftJson ?? "{}") as Record<string, unknown> & { 卡?: { kind?: string; content?: string } | null };
    新.总结 = 总结;
    if (!写了 && 新.卡?.kind === "add_followup") 新.卡 = { ...新.卡, content: 总结 };
    // 没写入的仍须 draft（写入的须 confirmed）：状态变了（被占成处理中）= 不落、回「正在写入」
    const 改 = await prisma.inboundCommunicationIngest.updateMany({ where: { id: 入站id, status: 写了 ? "confirmed" : "draft", draftJson: 行.draftJson }, data: { draftJson: JSON.stringify(新) } });
    if (改.count === 1) j = 新;
    else if ((await prisma.inboundCommunicationIngest.findUnique({ where: { id: 入站id }, select: { status: true } }))?.status !== (写了 ? "confirmed" : "draft")) throw new Error(正在写入话);
  }
  if (!j) throw new Error("草稿一直在变，没写进去");
  const 态 = 读卡片态(JSON.stringify(j));
  if (卡依赖 && 态 && !态.终) {
    const 新 = 去忙(总结落态(态, 总结, 写了));
    await 存态(入站id, 新);
    await 更新卡(新, 画卡(新), 卡依赖);
  }
}
