/**
 * 别线公海 + 90 天回避「给看到哪一档」全站只认这一处（T-0759 / T-0766；P-公海-21、E-881、E-585、E-978 第 5 条、E-1542）。
 * 先判回避，再判别线，最后看记录人。底层沿用 pool-line-view.ts（别线）和 cooldown-talk-hide.ts（回避），这里不另写口径。
 * 两个底层都自己包 看全部、按传进来的 me 判，不读「当前限定」：在调用处的 看全部() 里调也判得对。
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 回避豁免, 我回避的公海项目 } from "@/lib/biz-core/pool-owner";
import { 原负责人回避 } from "@/lib/project-core/pool-owner";
import { 创建人算市场成员 } from "@/lib/biz-core/creator-market";
import { 权限组织 } from "@/lib/biz-core/org";
import { 冷却起点 } from "@/lib/biz-core/pool-cooldown";
import { 读冷却天数 } from "@/lib/biz-core/return-cooldown-setting";
import { 冷却收起的沟通, 冷却内容不显示, 要判回避, 读沟通底, type 沟通底, type 沟通行 } from "@/lib/biz-core/cooldown-talk-hide";
import type { 谁 } from "@/lib/biz-core/permissions";
import { 别线公海客户们, 别线公海项目只给名, 别线沟通项目们, 别线内容不显示, 非别线公海客户条件 } from "@/lib/biz-core/pool-line-view";

export type 沟通档 = "照现状" | "本人正文" | "收起·回避" | "收起·别线";

/** 判定表（只写在这一处）：回避优先于「自己写的」 */
export const 判沟通档 = (x: { 回避: boolean; 别线: boolean; 本人: boolean }): 沟通档 =>
  x.回避 ? "收起·回避" : !x.别线 ? "照现状" : x.本人 ? "本人正文" : "收起·别线";

/** 别线 = 客户、挂的项目、或项目的客户在别线公海；打码 = 正文、附件名要打公海码（本人正文一律打；其余照调用处原来的判） */
export type 沟通给看 = { 档: 沟通档; 别线: boolean; 打码: boolean };

/** 调用处手上已有的，省一句。没收回 = 自己那一句 SQL 问过、这些客户和项目上没有从他手里收回的留痕（有收回痕SQL），回避不用再查；底 = 这批沟通的 读沟通底 */
type 已有 = { 没收回?: boolean; 底?: 沟通底 };

/**
 * 这批沟通逐条给看到哪一档（一次批量查）。没有「看的人」= 全照现状。
 * 公海内 = 沟通所属客户里已知在公海的 id（给了就不再查一遍；项目的客户不用给，这里自己判）。
 */
export async function 沟通给看档(me: 谁 | undefined, 行们: readonly 沟通行[], 现在: Date = new Date(), 公海内?: ReadonlySet<string>, 已有: 已有 = {}): Promise<Map<string, 沟通给看>> {
  const 出 = new Map<string, 沟通给看>();
  if (!行们.length) return 出;
  // 不限线的人没有别线（开关没开也回 null）
  const [判回避, 限线] = me ? [!已有.没收回 && (await 要判回避(me)), !!(await 非别线公海客户条件(me))] : [false, false];
  const 底 = me && (判回避 || 限线) ? 已有.底 ?? (await 读沟通底(me.id, 行们)) : null;
  const 回避 = 底 && 判回避 ? await 冷却收起的沟通(me, 行们, 现在, 底) : new Set<string>();
  const 别线 = me && 底 && 限线 ? await 别线的沟通(me, 行们, 底, 公海内 ?? 底.公海客户) : new Set<string>();
  for (const f of 行们) {
    const 档 = 判沟通档({ 回避: 回避.has(f.id), 别线: 别线.has(f.id), 本人: !!me && f.ownerId === me.id });
    出.set(f.id, { 档, 别线: 别线.has(f.id), 打码: 档 === "本人正文" });
  }
  return 出;
}

/**
 * 只要不照现状的那几条（客户页沟通、列表和名单的「最近一句」、X³、简报）：回避判全部行、不看公海按线开没开（T-0804），别线判客户、项目、项目的客户；不在表里 = 照原样。
 * 调用处按 档 判收不收（收起话）、按 打码 判打不打码，不按 别线 判
 */
export async function 别线沟通给看(me: 谁, 行们: readonly 沟通行[], 公海内?: ReadonlySet<string>, 已有: 已有 = {}): Promise<Map<string, 沟通给看>> {
  return new Map([...(await 沟通给看档(me, 行们, undefined, 公海内, 已有))].filter(([, g]) => g.档 !== "照现状"));
}

async function 别线的沟通(me: 谁, 行们: readonly 沟通行[], 底: 沟通底, 公海内: ReadonlySet<string>): Promise<Set<string>> {
  // 只判项目在公海、或项目的客户在公海的：别的项目不算别线，一个都没有就不用再查项目。
  // 项目的客户也要看（T-0803）：别线公海客户的项目能「关联客户」到看得到的客户，老数据里沟通也可能记在甲客户、挂在乙客户的项目上。项目就是这位客户自己的，由客户那一半判
  const 要判 = 行们.flatMap((f) => { const 挂 = 底.挂.get(f.id); return 挂 && (挂.项目在公海 || (挂.项目客户在公海 && 挂.项目客户 !== f.customerId)) ? [[f.id, 挂.项目] as const] : []; });
  const 挂 = new Map(要判);
  const [客, 项] = await Promise.all([
    别线公海客户们(me, 行们.flatMap((f) => (f.customerId ? [f.customerId] : [])), 公海内),
    别线沟通项目们(me, [...挂.values()]),
  ]);
  return new Set(行们.filter((f) => (!!f.customerId && 客.has(f.customerId)) || 项.has(挂.get(f.id) ?? "")).map((f) => f.id));
}

/** 正文收起时写哪句；不收起 = null */
export const 收起话 = (g: 沟通给看 | undefined): string | null =>
  g?.档 === "收起·回避" ? 冷却内容不显示 : g?.档 === "收起·别线" ? 别线内容不显示 : null;

export type 项目档 = "照现状" | "只给名" | "回避";
/** 这批项目给看到哪一档：回避 = 打不开；只给名 = 项目自己在别线公海，只给项目名、客户名，不进个数和合计。客户在别线公海、项目不在公海的 = 照现状 */
export async function 项目给看档(me: 谁, 项目ids: readonly string[]): Promise<Map<string, 项目档>> {
  const ids = [...new Set(项目ids)];
  if (!ids.length) return new Map();
  const [回避, 只名] = await Promise.all([
    回避豁免(me).then(async (免) => new Set(免 ? [] : [...(await 我回避的公海项目(prisma, me.id)), ...(await 回避客户的项目(me.id, ids))])),
    别线公海项目只给名(me.id, ids),
  ]);
  return new Map(ids.map((id) => [id, 回避.has(id) ? "回避" : 只名.has(id) ? "只给名" : "照现状"]));
}

/** 客户是他放走的、还在公海、未满 90 天：客户名下的项目不管进没进公海都算回避（同 visibility.ts 公海回避of）；市场成员自己建的照现成豁免 */
async function 回避客户的项目(meId: string, ids: string[]): Promise<string[]> {
  if (!原负责人回避()) return [];
  const 免自建 = 创建人算市场成员(await 权限组织(), meId);
  const 天 = await 读冷却天数();
  const 行 = await 看全部(() => 分段查(ids, (段) => prisma.project.findMany({ where: { id: { in: 段 }, ...(免自建 ? { creatorId: { not: meId } } : {}), customer: { is: { poolPrevOwnerId: meId, pool: { is: { at: { gte: 冷却起点(undefined, 天) } } } } } }, select: { id: true } })));
  return 行.map((p) => p.id);
}
