/**
 * AI 调用频控 · 落库版（二阶段 8.3 第一段）。
 *
 * 只在三样同时成立时走库：企业版 + 授权文件有效（授权模式不是「现状」）+ 开关 ai-rate-limit 显式 true。
 * ai-rate-limit 不在能力表（授权清单签发不出这个 key），所以这里不走 能力() / 新功能开着（按授权模式会因清单不含它而永远关），直接读开关。
 * 否则原样走 ai-quota.ts 的内存窗口——没授权文件的 c2 行为与改前完全一致，不收紧。
 * 落库：放行一次写一行 EntAiHit；「窗口内不足 AI_LIMIT 才写」是单条 INSERT…SELECT…WHERE，SQLite 单写者下原子，多进程也准。
 * 读库 / 写库出任何错：退回内存窗口（频控是防失控，不能因为它把 AI 整个拦死）。
 * 时钟由调用方注入（默认 Date.now），测试不用真实等待。
 */
import { prisma } from "@/lib/prisma";
import { AI_LIMIT, AI_WINDOW_MS, consumeAiQuota, userAiQuotaKey } from "@/lib/ai-quota";
import { 授权模式判定 } from "@/lib/capability";
import { 企业版 } from "@/lib/enterprise/switch";
import { 读能力开关 } from "@/lib/capability-store";

export function 落库频控生效(): boolean {
  try {
    // 先判企业版与开关，非企业版 / 托管版不读授权文件
    return 企业版() && 读能力开关("ai-rate-limit") === true && 授权模式判定() !== "现状";
  } catch {
    return false;
  }
}

/** 放行返回 null，超限返回需等待秒数。key 同 consumeAiQuota。 */
export async function consumeAiQuotaPersist(key: string, now = Date.now()): Promise<number | null> {
  if (!落库频控生效()) return consumeAiQuota(key, now);
  try {
    const 起 = now - AI_WINDOW_MS;
    await prisma.entAiHit.deleteMany({ where: { key, at: { lte: BigInt(起) } } });
    const id = `${now}-${Math.random().toString(36).slice(2)}-${process.pid}`;
    const n = await prisma.$executeRaw`INSERT INTO "EntAiHit" ("id","key","at") SELECT ${id}, ${key}, ${now} WHERE (SELECT COUNT(*) FROM "EntAiHit" WHERE "key" = ${key} AND "at" > ${起}) < ${AI_LIMIT}`;
    if (n > 0) return null;
    const 最早 = await prisma.entAiHit.findFirst({ where: { key, at: { gt: BigInt(起) } }, orderBy: { at: "asc" }, select: { at: true } });
    const wait = 最早 ? Math.ceil((Number(最早.at) + AI_WINDOW_MS - now) / 1000) : 1;
    return Math.max(wait, 1);
  } catch {
    console.warn("[ai-quota] 落库频控出错，退回内存窗口");
    // 退回内存窗口：多进程高争用时这一刻可能多放几次，设计上接受。
    return consumeAiQuota(key, now);
  }
}

export async function consumeUserAiQuotaPersist(user: { id: string; accountId?: string; workspaceId?: string }, now = Date.now()): Promise<number | null> {
  return consumeAiQuotaPersist(userAiQuotaKey(user), now);
}
