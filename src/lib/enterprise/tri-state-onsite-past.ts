/**
 * 驻场暂缓「填错了」：连同紧挨着的前一段一起作废（T-0971）。
 * 填错后又重新设置 / 续期的，旧那段已经收进历史，只去掉当前那条，旧段的天数还在顺延、客户到期日算晚。
 * 只认这位历史里最后收进去、有天数的那一段（最近一次重设 / 续期之前那段）；已作废的不再往前找，别的历史段不动。
 * 作废 = 在历史那一段上记「哪天、谁」，不删；算顺延时跳过（某人的暂缓段们）
 */
import { 算三态 } from "./tri-state";
import type { 组织 } from "./org";
import type { 驻场历史段, 驻场暂缓存档, 驻场暂缓当前 } from "./tri-state-onsite";
import { beijingDay } from "@/lib/business-clock";
import { 看全部 } from "@/lib/team-scope";
import { prisma } from "@/lib/prisma";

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
    const db = await import("./tri-state-db");
    const 规则 = await (await import("@/lib/project/org-rules-store")).生效组织规则();
    return await 看全部(async () => {
      const ids = await 名下们(c.userId, 从旧段起(c, 旧), { poolInvalidAt: null });
      const 到期日们 = async (按: 驻场暂缓存档) => {
        const 出 = new Map<string, string>();
        for (const [id, x] of await db.收三态客户(prisma, ids, 规则, org, 现在, { 暂缓存: 按 })) {
          // 还在暂缓里的按「到期那天恢复」算现在的到期日
          const r = 算三态({ ...x.事实, 驻场暂缓中: false }, 规则.三态, 今天);
          if (!r.计时 || r.订单在推 || r.被挡) continue;
          const 日 = r.最早进公海日 && r.最早进公海日 > r.节点.进公海 ? r.最早进公海日 : r.节点.进公海;
          出.set(id, 日 < 今天 ? 今天 : 日);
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
