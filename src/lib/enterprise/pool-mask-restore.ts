/**
 * 公海里的沟通在页面上是打码的样子（公海文字打码），改沟通框拿它当初值：交回来时绝不能把打码样子存进库（客户页、项目详情共用 saveFollowUp 这一处挡）。
 * 没动过的换回库里原文；动过、打码段还在的整条拒——不猜哪个码对哪个号。不看此刻在不在公海：页面开着时客户被领走，交回来的还是打码样子。
 */
import { 公海文字打码, 在公海的客户们 } from "./phone-mask";
import { prisma } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 看全部 } from "@/lib/team-scope";
import type { 卡点卡 } from "@/lib/project/blocker-view";
import type { 线索验证 } from "@/lib/project/lead-verify";

export const 打码不能存话 = "号码是打码后的样子，不能存：客户在公海请先领取再改内容，已经领取的刷新后再改";

const 齐 = (s: string) => s.replace(/\r\n?/g, "\n").trim();

/** 交回来的一段字 → 该存的字；null = 里头还有打码段，拒存 */
export async function 公海码换回(交回: string, 原: string | null | undefined, 客户id: string): Promise<string | null> {
  if (!原 || !交回.includes("*") || 齐(交回) === 齐(原)) return 交回;
  const 码 = 公海文字打码(原, true);
  if (码 === 原) return 交回;
  if (齐(交回) === 齐(码)) return 原;
  const 段们 = (码.match(/[0-9A-Za-z+_-]*\*{2,}[0-9A-Za-z_-]*/g) ?? []).filter((k) => !原.includes(k));
  if (段们.some((k) => 交回.includes(k))) return null;
  // 打码段被改动过几位、对不上原样：客户还在公海就一样拒；不在公海的可能是人自己写的星号，照存
  if (/\*{2,}/.test(交回) && !/\*{2,}/.test(原) && (await 在公海的客户们([客户id])).has(客户id)) return null;
  return 交回;
}

/** 改沟通交回来的标题、内容、参与人一起换回；有一格拒就整条拒 */
export async function 沟通公海码换回<T extends { content: string; title?: string | null; participants?: string | null }>(
  input: T, 原: { content: string; title: string; participants: string | null; customerId: string },
): Promise<{ ok: true; input: T } | { ok: false; error: string }> {
  const 出 = { ...input };
  for (const 格 of ["content", "title", "participants"] as const) {
    const v = input[格];
    if (typeof v !== "string") continue;
    const 换 = await 公海码换回(v, 原[格], 原.customerId);
    if (换 === null) return { ok: false, error: 打码不能存话 };
    Object.assign(出, { [格]: 换 });
  }
  return { ok: true, input: 出 };
}

/** 项目详情的线索验证：无效原因、说明里的号码打公海码（同客户页历史变更） */
export function 验证公海打码(v: 线索验证 | null, 在公海: boolean): 线索验证 | null {
  if (!v || !在公海) return v;
  return { ...v, 无效原因: 公海文字打码(v.无效原因, true), 痕: v.痕.map((l) => ({ ...l, reason: 公海文字打码(l.reason, true), note: 公海文字打码(l.note, true) })) };
}

/** 项目详情的卡点：标题、描述、求助、处理和流转说明里的号码打公海码（同客户页历史变更） */
export function 卡点公海打码(k: 卡点卡, 在公海: boolean): 卡点卡 {
  if (!在公海) return k;
  const 打 = <T extends string | null>(s: T): T => 公海文字打码(s, true);
  return {
    ...k, title: 打(k.title), description: 打(k.description), resourceRequest: 打(k.resourceRequest), solution: 打(k.solution), result: 打(k.result),
    认领: k.认领.map((c) => ({ ...c, note: 打(c.note) })), 流转: k.流转.map((l) => ({ ...l, note: 打(l.note) })),
  };
}

/** 这些沟通现在记在哪位客户名下（id → 客户 id）。只拿来判打不打码，不看打开的人看不看得到 */
export async function 沟通现客户们(ids: readonly (string | null)[]): Promise<Map<string, string>> {
  const 有 = [...new Set(ids.filter((x): x is string => !!x))];
  const 行 = await 看全部(() => 分段查(有, (段) => prisma.followUp.findMany({ where: { id: { in: 段 } }, select: { id: true, customerId: true } })));
  return new Map(行.map((f) => [f.id, f.customerId]));
}
