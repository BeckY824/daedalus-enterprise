/**
 * 公海里的沟通在页面上是打码的样子（公海文字打码），改沟通框拿它当初值：交回来时绝不能把打码样子存进库（客户页、项目详情共用 saveFollowUp 这一处挡）。
 * 项目备注同理：就地改、转给、编辑弹窗都经 lib/project/db.ts 改项目 挡，导入改备注在 enterprise-import/project-target.ts 挡。
 * 没动过的换回库里原文；动过、打码段还在的整条拒——不猜哪个码对哪个号。这两条不看此刻在不在公海：页面开着时客户被领走，交回来的还是打码样子。
 * 所以负责人在已领取的客户上把整号手改成同样的打码样子，也会换回原文或拒：交回来的字和旧页面一模一样，按此刻在不在公海分不清，宁可不丢号。
 * 原文里已经没有那个号（别人刚改过、清空了）的打码段：客户在公海一律拒，不盖掉别人的字；不在公海的照存。
 */
import { 公海文字打码, 在公海的客户们 } from "@/lib/biz-core/phone-mask";
import { 正文号打码 } from "@/lib/biz-core/talk-mask";
import { prisma } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 看全部 } from "@/lib/team-scope";
import { 冷却内容不显示, type 沟通行 } from "@/lib/biz-core/cooldown-talk-hide";
import { 收起话, 沟通给看档 } from "@/lib/biz-core/pool-line-scope";
import type { 谁 } from "@/lib/biz-core/permissions";
import { 别线内容不显示 } from "@/lib/biz-core/pool-line-view";
import type { 卡点视图 } from "@/lib/project-core/blocker";
import type { 线索验证 } from "@/lib/project-core/lead-verify-shapes";

export const 打码不能存话 = "号码是打码后的样子，不能存：把带星号的地方删掉或重写；要留着原号码，客户在公海请先领取再改，已经领取的刷新后再改";

const 齐 = (s: string) => s.replace(/\r\n?/g, "\n").trim();

/** 打码函数真会产出的一段：四颗星，前面最多 3 个字符（138、+86、ab）或区号加横线（010-、0571-），后面最多 4 个 */
const 码段样 = /(?:0\d{2,3}-|\+?[0-9A-Za-z_]{1,3})?\*{4}[0-9A-Za-z]{0,4}/g;
const 几处 = (s: string, k: string) => s.split(k).length - 1;

/** 打码段被人改动过几位（138***、**1234）：和这段原文打出来的某一段同头或同尾，或者数字夹着星号。「**急**」这类强调不算 */
function 像残码(交回: string, 原: string, 段们: string[]): boolean {
  if (/\*{4}/.test(交回) && !/\*{4}/.test(原)) return true;
  const 有 = (k: string) => 交回.includes(k) && !原.includes(k);
  if (段们.some((k) => { const [头, 尾] = k.split("****"); return (!!头 && 有(`${头}**`)) || (!!尾 && 有(`**${尾}`)); })) return true;
  return (交回.match(/\d+\*{2,}\d+/g) ?? []).some((k) => !原.includes(k));
}

/**
 * 交回来的一段字 → 该存的字；null = 里头还有打码段，拒存。
 * 原文自己就写着同样的打码段、又有同一个号的整号时，分不清交回来的是哪一个：一样拒，不丢号。
 * 在公海：客户 id（现查），或已经在事务里的调用方给的判法（事务占着唯一连接，不能再用全局连接查）
 */
export async function 公海码换回(交回: string, 原: string | null | undefined, 在公海: string | (() => Promise<boolean>)): Promise<string | null> {
  const 底 = 原 ?? "";
  if (!交回.includes("*") || 齐(交回) === 齐(底)) return 交回;
  // 页面上两种打法：公海的、教练看别人客户的（多认带称呼的座机和微信号）
  const 码们 = [公海文字打码(底, true), 正文号打码(底)];
  if (码们.some((码) => 码 !== 底 && 齐(交回) === 齐(码))) return 底;
  const 段们 = [...new Set(码们.flatMap((码) => (码.match(码段样) ?? []).filter((k) => 几处(码, k) > 几处(底, k))))];
  if (段们.some((k) => 交回.includes(k))) return null;
  // 对不上现在原文的打码段（原文刚被别人改过、清空了，旧页面交回来的）和残码：客户还在公海就一样拒；不在公海的可能是人自己写的星号，照存
  const 多出来的 = (交回.match(码段样) ?? []).some((k) => !底.includes(k));
  if ((多出来的 || 像残码(交回, 底, 段们)) && (typeof 在公海 === "string" ? (await 在公海的客户们([在公海])).has(在公海) : await 在公海())) return null;
  return 交回;
}

export const 收起不能改话 = "这条的内容没有显示出来，不能改";
/** 这个人看这条是收起的（回避期内、别线公海，和页面同一把尺）就不能改：他手上没有原文，不管交回来什么都会盖掉（T-0804）。能改 = null */
export async function 收起的不能改(me: 谁, f: 沟通行): Promise<string | null> {
  return 收起话((await 沟通给看档(me, [f])).get(f.id)) ? 收起不能改话 : null;
}

/** 改沟通交回来的标题、内容、参与人一起换回；有一格拒就整条拒 */
export async function 沟通公海码换回<T extends { content: string; title?: string | null; participants?: string | null }>(
  input: T, 原: { content: string; title: string; participants: string | null; customerId: string },
): Promise<{ ok: true; input: T } | { ok: false; error: string }> {
  // 正文收起的行，框里是那句提示：存回去会盖掉原文（T-0804）。改过几个字的由 收起的不能改 按人判，这里再兜一道原样交回的
  if (input.content === 冷却内容不显示 || input.content === 别线内容不显示) return { ok: false, error: 收起不能改话 };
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
  return v && 在公海 ? 验证逐格打(v, 公海打) : v;
}
type 打字 = <T extends string | null>(s: T) => T;
const 公海打: 打字 = (s) => 公海文字打码(s, true);
/** 手写的格子都在这里列；公海码、教练码（project-page-coach-mask.ts）共用 */
export const 验证逐格打 = (v: 线索验证, 打: 打字): 线索验证 => ({ ...v, 无效原因: 打(v.无效原因), 痕: v.痕.map((l) => ({ ...l, reason: 打(l.reason), note: 打(l.note) })) });

/** 卡点（项目详情、复盘卡点看板同一个出口 blocker.ts 成视图）：标题、阻碍原因、描述、求助、处理和流转说明里的号码打公海码（同客户页历史变更） */
export function 卡点公海打码(k: 卡点视图, 在公海: boolean): 卡点视图 {
  return 在公海 ? 卡点逐格打(k, 公海打) : k;
}
type 卡点字 = Pick<卡点视图, "title" | "原阻碍主体" | "description" | "resourceRequest" | "solution" | "result"> & { 原因们: { name: string }[]; 认领: { note: string | null }[]; 流转: { note: string | null }[] };
export function 卡点逐格打<K extends 卡点字>(k: K, 打: 打字): K {
  // 阻碍原因可以自己打字，超长会截断：截剩半截的号码认不出是号码，7 位以上的连号也收起（标题是「类型 · 原因」拼的，同样收）
  const 打原因 = (s: string) => 打(s).replace(/\d{7,}/g, (n) => `${n.slice(0, 3)}****`);
  return {
    ...k, title: 打原因(k.title), 原因们: k.原因们.map((r) => ({ ...r, name: 打原因(r.name) })), 原阻碍主体: 打(k.原阻碍主体), description: 打(k.description), resourceRequest: 打(k.resourceRequest), solution: 打(k.solution), result: 打(k.result),
    认领: k.认领.map((c) => ({ ...c, note: 打(c.note) })), 流转: k.流转.map((l) => ({ ...l, note: 打(l.note) })),
  };
}

/** 这些沟通现在记在哪位客户名下（id → 客户 id）。只拿来判打不打码，不看打开的人看不看得到 */
export async function 沟通现客户们(ids: readonly (string | null)[]): Promise<Map<string, string>> {
  const 有 = [...new Set(ids.filter((x): x is string => !!x))];
  const 行 = await 看全部(() => 分段查(有, (段) => prisma.followUp.findMany({ where: { id: { in: 段 } }, select: { id: true, customerId: true } })));
  return new Map(行.map((f) => [f.id, f.customerId]));
}
