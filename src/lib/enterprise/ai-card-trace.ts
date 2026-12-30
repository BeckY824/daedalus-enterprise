/**
 * 麦麦出卡留底（T-1672）：首页出的每张卡记原样，确认 / 忽略时记结果和人改了哪几格。
 * 内部记录，页面不读。开关 ai-card-trace 默认关，关着一行不写。
 * 记不上不能挡出卡和写入：全部吞掉，日志只写错误名（卡内容不许进日志）。
 */
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { 新功能开着 } from "@/lib/capability";

export const 出卡留底功能键 = "ai-card-trace";

type 留底库 = Pick<Prisma.TransactionClient, "entAiCardTrace">;
type 格们 = Record<string, unknown>;

/** 卡上这几格不是人能改的内容（或是系统带的、提交时才有的），不参与比对 */
const 不比 = new Set(["id", "卡号", "段号", "记过", "现值", "reason", "候选", "换自", "customerName", "targetName", "手写门槛", "录音", "走申请", "留样"]);

const 记错 = (在: string, e: unknown) => console.error(`[ai-card-trace] ${在}失败：${e instanceof Error ? e.name : "未知错误"}`);
/** 化成可比的样子：空串、null、空数组、空格子丢掉；对象键排序；带时分的日期串按时刻比 */
function 化形(v: unknown): unknown {
  if (v === undefined || v === null || v === "") return undefined;
  if (typeof v === "string") {
    const 时 = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(v) ? Date.parse(v) : NaN;
    return Number.isNaN(时) ? v : { 时刻: 时 };
  }
  if (typeof v !== "object") return v;
  if (Array.isArray(v)) {
    const 项 = v.map(化形).filter((x) => x !== undefined);
    return 项.length ? 项 : undefined;
  }
  const 格 = Object.keys(v).sort().flatMap((k) => {
    const x = 化形((v as 格们)[k]);
    return x === undefined ? [] : [[k, x] as const];
  });
  return 格.length ? Object.fromEntries(格) : undefined;
}
const 归一 = (v: unknown) => JSON.stringify(化形(v) ?? null);

export function 逐格比(原: 格们, 交: 格们): Record<string, { 原: unknown; 新: unknown }> {
  const 改了: Record<string, { 原: unknown; 新: unknown }> = {};
  for (const k of new Set([...Object.keys(原), ...Object.keys(交)])) {
    if (!不比.has(k) && 归一(原[k]) !== 归一(交[k])) 改了[k] = { 原: 原[k] ?? null, 新: 交[k] ?? null };
  }
  return 改了;
}

/** 出卡时调。记上了的卡打上 留样，浏览器凭它才回报「忽略」；开关关着卡一字不动 */
export async function 记原卡(我: { id: string; 视图由?: unknown }, 卡们: readonly { kind: string; 卡号?: string; 留样?: true }[]): Promise<void> {
  if (我.视图由 || !新功能开着(出卡留底功能键)) return;
  for (const 卡 of 卡们) {
    if (!卡.卡号) continue;
    try {
      await prisma.entAiCardTrace.create({ data: { userId: 我.id, cardNo: 卡.卡号, kind: 卡.kind, card: JSON.stringify(卡) } });
      卡.留样 = true;
    } catch (e) {
      记错("记原卡", e);
    }
  }
}

/** 确认写成时调（有事务的传事务）。按 userId 认卡；没原卡、别人的卡号、已经记过确认，都跳过 */
export async function 记确认(库: 留底库, userId: string, 卡号: string, 交: object): Promise<void> {
  if (!新功能开着(出卡留底功能键)) return;
  try {
    const 行 = await 库.entAiCardTrace.findUnique({ where: { userId_cardNo: { userId, cardNo: 卡号 } }, select: { card: true, result: true } });
    if (!行 || 行.result === "确认") return;
    const 改了 = 逐格比(JSON.parse(行.card) as 格们, 交 as 格们);
    await 库.entAiCardTrace.updateMany({
      where: { userId, cardNo: 卡号, result: { not: "确认" } },
      data: { result: "确认", changed: Object.keys(改了).length ? JSON.stringify(改了) : "", decidedAt: new Date() },
    });
  } catch (e) {
    记错("记确认", e);
  }
}

/** 人点了忽略。只记还没有结果的卡 */
export async function 记忽略(userId: string, 卡号: string): Promise<void> {
  if (!新功能开着(出卡留底功能键)) return;
  try {
    await prisma.entAiCardTrace.updateMany({ where: { userId, cardNo: 卡号, result: "" }, data: { result: "忽略", decidedAt: new Date() } });
  } catch (e) {
    记错("记忽略", e);
  }
}
