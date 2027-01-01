/**
 * 第 43 天客户同日进公海的项目不出三选一（E-1279 回 1A：项目跟客户一起进公海，负责人不用再选）。
 * 卡、冷项目列表、每日汇总三处共用这一个判断：项目到三选一那天（起日 = 今天 − 没动静天数 + 三选一起的天数）等于它的客户预计进公海那天、且客户不是被同事的项目挡着进不去，就算「同日」。
 * 客户预计进公海日 = 按这位客户现在的全部事实走一遍 算三态，取三个节点，再按「待回收那天起提醒准时发满」排最早进公海日（待回收最早进公海日，同客户列表的退路排法）；
 * 订单在推、不计时、被挡的算不出 = 不同日（项目照常出卡）。只对到档的几个项目算，不是全量。
 */
import { beijingDay } from "@/lib/business-clock";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 读组织 } from "@/lib/biz-core/org";
import { 算三态, 加天, 待回收最早进公海日 } from "@/lib/biz-core/tri-state";
import { 收三态客户 } from "./tri-state-db";

/** 客户 id → 预计进公海那天（北京日）；算不出的不在 Map 里 */
export async function 客户预计进公海日们(客户ids: readonly string[], 现在: Date): Promise<Map<string, string>> {
  const 出 = new Map<string, string>();
  if (!客户ids.length) return 出;
  const 规则 = await 生效组织规则();
  const 今天 = beijingDay(现在);
  const 客户们 = await 看全部(async () => 收三态客户(prisma, [...new Set(客户ids)], 规则, await 读组织(), 现在));
  for (const c of 客户们.values()) {
    const r = 算三态(c.事实, 规则.三态, 今天);
    if (!r.计时 || r.订单在推 || r.被挡) continue;
    // 不看钟上现在记了几次提醒：夜扫每天 00:05 先扫、汇总 08:30 才出，到点那天的提醒必已发；按「待回收那天起提醒准时发满」排，和重数时口径一致
    出.set(c.id, 待回收最早进公海日(r.节点, 规则.三态[r.套].进公海, r.节点.待回收, 0, null));
  }
  return 出;
}

/** 这些到档项目里「客户同日进公海」的项目 id；项目们带 到档起日（到三选一那天的北京日） */
export async function 同日进公海的项目们(项目们: readonly { id: string; customerId: string; 起日: string }[], 现在: Date): Promise<Set<string>> {
  const 出 = new Set<string>();
  if (!项目们.length) return 出;
  const 进 = await 客户预计进公海日们(项目们.map((p) => p.customerId), 现在);
  for (const p of 项目们) if (进.get(p.customerId) === p.起日) 出.add(p.id);
  return 出;
}

/** 项目到三选一那天：今天往回 / 往后数 起 − 天 天（天 = 现在没动静天数，起 = 本次出卡的没动静天数） */
export const 到档起日 = (今天: string, 天: number, 起: number): string => 加天(今天, 起 - 天);
