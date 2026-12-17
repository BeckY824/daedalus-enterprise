/**
 * T-0532 凑字 / 敷衍判定的 AI 语义复核（纯函数 + 存取，不碰别的表）。
 *
 * 规则判成「凑字 / 敷衍短句 / 整词重复」（tri-state-quota.ts AI复核原因们）的沟通，保存后交 AI 复核一次：
 * AI 判「是认真的业务记录」→ 改判有效；否则维持无效。AI 只能把无效改有效，规则判有效的从不送（调用方只在软判定时才来）。
 * AI 不通 / 超时 / 返回不合格式 → 按有效算（不冤枉人），存一行「未复核」+ 备注「AI 未复核，按有效」。
 * 结论存 EntFollowAiJudge（带正文指纹，正文改了就不再算数）；各处现算只读它（读沟通附件们 带出 附件.AI复核），不再现调 AI。
 * 送 AI 的只有这条沟通正文（不带客户名、员工名；长数字串先打码），要求只回 {"认真": true/false}。
 */
import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma";
import { 分段查 } from "@/lib/sql-chunk";

export const AI复核超时毫秒 = 8000;
export const AI未复核备注 = "AI 未复核，按有效";
export type AI结论 = "认真" | "不认真" | "未复核";
/** 判官回 true = 认真的业务记录；false = 凑数 / 敷衍；null = 返回格式不合格。抛错 / 超时由调用方当「未复核」 */
export type 判官 = (正文: string, 超时毫秒: number) => Promise<boolean | null>;

/** 7 位以上的连续数字（中间可隔空格 / 横线）当号码打码；型号里的短数字保留 */
export const 打码 = (正文: string): string => 正文.replace(/\+?\d(?:[\s-]?\d){6,}/g, "[号码]").replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[邮箱]");
export const 指纹 = (正文: string | null | undefined): string => createHash("sha1").update((正文 ?? "").trim()).digest("hex");

export const 提示词系统 = "你审查销售写给自己 CRM 的一条客户沟通记录。判断它是不是认真的业务记录：包含实际的沟通事实、客户需求、型号、数字或下一步，哪怕里面夹着重复的英文缩写、型号或数字，也算认真。纯粹同一个字 / 词反复凑字数、或只有「好的」「收到」这类敷衍短句，不算认真。只输出 JSON：{\"认真\": true} 或 {\"认真\": false}。";
export const 提示词用户 = (正文: string): string => `沟通记录：\n${打码(正文).slice(0, 2000)}`;

/** 判官回答必须正好是 {认真: boolean}（别的键忽略，类型不对 = 不合格） */
export function 解析判官回答(x: unknown): boolean | null {
  if (!x || typeof x !== "object") return null;
  const v = (x as Record<string, unknown>)["认真"];
  return typeof v === "boolean" ? v : null;
}

export async function 复核一条(正文: string, 判官们: 判官, 超时 = AI复核超时毫秒): Promise<AI结论> {
  let 计时: ReturnType<typeof setTimeout> | undefined;
  try {
    const 答 = await Promise.race([判官们(正文, 超时), new Promise<never>((_, 拒) => { 计时 = setTimeout(() => 拒(new Error("超时")), 超时 + 500); })]);
    return 答 === null ? "未复核" : 答 ? "认真" : "不认真";
  } catch {
    return "未复核";
  } finally {
    if (计时) clearTimeout(计时);
  }
}

type 读库 = Pick<Prisma.TransactionClient, "entFollowAiJudge">;
/** 这批沟通里复核过、且指纹对得上的：认真 / 未复核 = 有效，不认真 = 无效（维持）。分段查，别的沟通不在表里 */
export async function 读AI复核们(ids: readonly string[], db: 读库): Promise<Map<string, "有效" | "无效">> {
  const 出 = new Map<string, "有效" | "无效">();
  const 全 = [...new Set(ids)];
  if (!db.entFollowAiJudge) return 出;
  try {
    const 行们 = await 分段查(全, (段) => db.entFollowAiJudge.findMany({ where: { followUpId: { in: 段 } }, select: { followUpId: true, status: true, hash: true, followUp: { select: { content: true } } } }));
    for (const r of 行们) if (r.hash === 指纹(r.followUp.content)) 出.set(r.followUpId, r.status === "不认真" ? "无效" : "有效");
  } catch (e) {
    // 迁移还没上（表不存在）也不能让判有效沟通整条链断掉：当没有复核结论，按规则判
    console.warn("[AI复核] 读结论失败，按规则判：", e instanceof Error ? e.message.slice(0, 120) : e);
  }
  return 出;
}

export async function 落AI复核(db: 读库, followUpId: string, 正文: string, 结论: AI结论, 模型?: string | null): Promise<void> {
  const 数据 = { status: 结论, hash: 指纹(正文), model: 模型 ?? null, note: 结论 === "未复核" ? AI未复核备注 : null, at: new Date() };
  await db.entFollowAiJudge.upsert({ where: { followUpId }, create: { followUpId, ...数据 }, update: 数据 });
}
