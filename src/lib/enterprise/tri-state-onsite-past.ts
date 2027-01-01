/**
 * 驻场暂缓「填错了」：连同紧挨着的前一段一起作废（T-0971）。
 * 填错后又重新设置 / 续期的，旧那段已经收进历史，只去掉当前那条，旧段的天数还在顺延、客户到期日算晚。
 * 只认这位历史里最后收进去、有天数的那一段（最近一次重设 / 续期之前那段）；已作废的不再往前找，别的历史段不动。
 * 作废 = 在历史那一段上记「哪天、谁」，不删；算顺延时跳过（某人的暂缓段们）
 */
import { 三态扫过键, 加天, 算三态, 项目挡着, type 三态事实 } from "@/lib/biz-core/tri-state";
import type { 组织 } from "@/lib/biz-core/org";
import type { 驻场历史段, 驻场暂缓存档, 驻场暂缓当前 } from "./tri-state-onsite";
import { beijingDay } from "@/lib/business-clock";
import { 看全部 } from "@/lib/team-scope";
import { prisma } from "@/lib/prisma";
import { getSetting } from "@/lib/settings";
import type { 组织规则 } from "@/lib/project-core/org-rules";

export type 旧段 = { 起日: string; 止日: string };
/** 去掉以后几位快进公海、最早哪天凌晨几位 */
export type 填错影响 = { 总数: number; 最早日: string | null; 最早数: number };
export function 数影响(们: readonly { 进日: string }[] | "没开" | null): 填错影响 | null {
  if (!们 || 们 === "没开") return null;
  const 最早日 = 们[0]?.进日 ?? null;
  return { 总数: 们.length, 最早日, 最早数: 们.filter((x) => x.进日 === 最早日).length };
}
/** 同样「现在 → 去掉后」到期日的客户合成一条 */
export type 到期日变化 = { 原: string; 新: string; 数: number };
export type 连旧段预览 = 旧段 & { 影响: 填错影响; 变化: 到期日变化[] };

const 旧段位 = (历史: readonly 驻场历史段[], userId: string): number => {
  const i = 历史.findLastIndex((x) => x.userId === userId && x.起日 < x.止日);
  return i >= 0 && !历史[i].作废 ? i : -1;
};

/** 能和当前这条一起去掉的前一段；没有 null */
export function 可连旧段(存: 驻场暂缓存档, userId: string): 旧段 | null {
  const x = 存.历史[旧段位(存.历史, userId)];
  return x ? { 起日: x.起日, 止日: x.止日 } : null;
}

/** 把前一段记成作废；和页面上看到的那段对不上（刚被改过）= null */
export function 作废旧段(存: 驻场暂缓存档, userId: string, 旧: 旧段, 日: string, 人Id: string): 驻场暂缓存档 | null {
  const i = 旧段位(存.历史, userId);
  if (i < 0 || 存.历史[i].起日 !== 旧.起日 || 存.历史[i].止日 !== 旧.止日) return null;
  return { ...存, 历史: 存.历史.map((x, j) => (j === i ? { ...x, 作废: { 日, 人Id } } : x)) };
}

/** 两段一起去掉时按较早的开始日算：从那天起转走的客户也带着旧段的天数 */
export const 从旧段起 = (c: 驻场暂缓当前, 旧: 旧段 | null | undefined): 驻场暂缓当前 => (旧 && 旧.起日 < c.起日 ? { ...c, 起日: 旧.起日 } : c);

/** 下一遍夜扫是哪天的（今天那遍已经跑过 = 明天凌晨）、今天的提醒发过没有 */
export type 下遍 = { 今天: string; 扫日: string; 今天提醒过: boolean };
export async function 读下遍(今天: string): Promise<下遍> {
  const { 三态提醒水位键 } = await import("./tri-state-notice");
  const 扫过 = await getSetting<string>(三态扫过键);
  return { 今天, 扫日: typeof 扫过 === "string" && 扫过.slice(0, 10) === 今天 ? 加天(今天, 1) : 今天, 今天提醒过: (await getSetting<string>(三态提醒水位键)) === 今天 };
}

/**
 * 按下一遍夜扫算这位客户哪天进公海；「最早进公海」、发给负责人的通知、「变成哪天」都从这里出数。今天的提醒还没发的，先当今天发了再往后推。
 * 到那遍还没进即将回收的按进公海节点；不计时 = null
 */
export function 下遍进日(x: 三态事实, 三态: 组织规则["三态"], 遍: 下遍) {
  let 事实 = x;
  if (遍.扫日 > 遍.今天 && !遍.今天提醒过) {
    const 今 = 算三态(事实, 三态, 遍.今天);
    if (今.计时 && 今.提醒?.事由 === "待回收提醒") 事实 = { ...事实, 本轮待回收提醒次数: 今.提醒.第几次 ?? 1, 本轮最近待回收提醒日: 遍.今天 };
  }
  const r = 算三态(事实, 三态, 遍.扫日);
  if (!r.计时) return null;
  const 快进 = r.状态 === "待回收" || r.状态 === "该进公海";
  const 日 = r.状态 === "该进公海" ? 遍.扫日 : 快进 ? r.最早进公海日 ?? 遍.扫日 : r.节点.进公海;
  return { r, 快进, 进日: 日 < 遍.扫日 ? 遍.扫日 : 日 };
}

/**
 * 这些客户里夜扫收得走的，返回「按某份暂缓存档读他们的事实」：交接中、等审批放回、有同事在推项目挡着的不在里面。
 * 「最早进公海」和「变成哪天」共用
 */
export async function 夜扫收得走(名下: string[], 规则: 组织规则, org: 组织, 现在: Date) {
  const db = await import("./tri-state-db");
  const 不收 = new Set([...(await db.交接挡住的(prisma, 名下)), ...(await (await import("./release-cap")).待审批的客户ids(prisma))]);
  const ids = 名下.filter((id) => !不收.has(id));
  // r.被挡 到该进公海那天才为真；还在即将回收的，有同事在推的项目到那天也收不走，这里就排掉
  return async (按: 驻场暂缓存档) => [...(await db.收三态客户(prisma, ids, 规则, org, 现在, { 暂缓存: 按 }))].filter(([, x]) => !项目挡着(x.事实.项目们));
}

/** 撤销框里「前一段」那行：两段都去掉后，几位快进公海、客户的到期日从哪天变成哪天。只看不写；算不出来 / 三态没开 = null */
export async function 预览连旧段(存: 驻场暂缓存档, c: 驻场暂缓当前, 旧: 旧段, org: 组织, 现在: Date): Promise<连旧段预览 | null> {
  try {
    const 今天 = beijingDay(现在);
    const 作 = 作废旧段(存, c.userId, 旧, 今天, "");
    if (!作) return null;
    const 后 = { ...作, 当前们: 作.当前们.filter((x) => x.userId !== c.userId) };
    const { 填错影响of, 名下们 } = await import("./tri-state-onsite");
    const 影响 = 数影响(await 填错影响of(后, c, org, 现在, { 旧, 原历史: 存.历史 }));
    if (!影响) return null;
    const 规则 = await (await import("@/lib/project-core/org-rules-store")).生效组织规则();
    const 遍 = await 读下遍(今天);
    return await 看全部(async () => {
      const ids = await 名下们(c.userId, 从旧段起(c, 旧), { poolInvalidAt: null });
      const 读 = await 夜扫收得走(ids, 规则, org, 现在);
      const 到期日们 = async (按: 驻场暂缓存档) => {
        const 出 = new Map<string, string>();
        for (const [id, x] of await 读(按)) {
          // 还在暂缓里的按「到期那天恢复」算现在的到期日
          const 算 = 下遍进日({ ...x.事实, 驻场暂缓中: false }, 规则.三态, 遍);
          if (!算 || 算.r.订单在推 || 算.r.被挡) continue;
          出.set(id, 算.进日);
        }
        return 出;
      };
      const 原们 = await 到期日们(存), 新们 = await 到期日们(后);
      const 并 = new Map<string, 到期日变化>();
      for (const [id, 新] of 新们) {
        const 原 = 原们.get(id);
        if (!原 || 新 >= 原) continue;
        const k = `${新}|${原}`;
        并.set(k, { 原, 新, 数: (并.get(k)?.数 ?? 0) + 1 });
      }
      return { ...旧, 影响, 变化: [...并.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, v]) => v) };
    });
  } catch (e) {
    console.error("驻场暂缓：算连前一段去掉的影响失败", e);
    return null;
  }
}
