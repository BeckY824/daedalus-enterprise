/** 渠道页「按主渠道」看时的并行和筛选（从 channel-main-core 挪出，T-1706）。纯函数，客户端组件也 import */
import { type 主渠道行, 是历史渠道, 主渠道显示名 } from "@/lib/enterprise/channel-main-core";
import { 合并统计, type 渠道统计 } from "@/packs/channels/lib/channel-stats";

/** 渠道页「按主渠道」看时的一行（P-渠道-01 附.5 统计按两层） */
export type 主渠道汇总 = {
  /** 行键：挂了主渠道的是主渠道 id，还没补挂的老渠道按主渠道名归一组 */
  id: string;
  name: string;
  mainId: string | null;
  子渠道数: number;
  /** 主渠道启用着（没补挂的：底下有一个启用的子渠道就算） */
  active: boolean;
  历史: boolean;
  /** 主渠道自己的负责人、渠道属性（迁移 118）；没填、或这一行是还没补挂主渠道的老渠道 = null */
  负责人id: string | null;
  负责人: string | null;
  属性: string | null;
  统计: 渠道统计;
};

/**
 * 把（已经筛过的）子渠道行按主渠道并成一行：统计用 合并统计；没补挂主渠道的老渠道按全称前半段归组。
 * 顺序跟着行里第一次出现的顺序走
 */
export function 按主渠道汇总(
  行们: readonly { name: string; platform: string | null; mainId?: string | null; active: boolean; 统计?: 渠道统计 }[],
  主渠道们: readonly 主渠道行[],
): 主渠道汇总[] {
  const 主表 = new Map(主渠道们.map((m) => [m.id, m]));
  const 组 = new Map<string, { 名: string; mainId: string | null; 启用: boolean; 统计们: 渠道统计[]; 数: number }>();
  for (const r of 行们) {
    const m = r.mainId ? 主表.get(r.mainId) : undefined;
    const 名 = m?.name ?? 主渠道显示名(r.name, r.platform);
    const 键 = m ? m.id : `名:${名}`;
    const g = 组.get(键) ?? 组.set(键, { 名, mainId: m?.id ?? null, 启用: false, 统计们: [], 数: 0 }).get(键)!;
    g.数 += 1;
    if (r.统计) g.统计们.push(r.统计);
    if (!m && r.active) g.启用 = true;
  }
  return [...组.entries()].map(([键, g]) => {
    const m = g.mainId ? 主表.get(g.mainId) : undefined;
    return { id: 键, name: g.名, mainId: g.mainId, 子渠道数: g.数, active: m ? m.active : g.启用, 历史: 是历史渠道(m?.category), ...主归属(m), 统计: 合并统计(g.统计们) };
  });
}

/** 主渠道自己的负责人、属性：有负责人 id 但人查不到名字的，名字给 null（界面写「已不在的成员」） */
function 主归属(m: 主渠道行 | undefined): Pick<主渠道汇总, "负责人id" | "负责人" | "属性"> {
  return { 负责人id: m?.ownerId || null, 负责人: m?.ownerId ? m.ownerName ?? null : null, 属性: m?.attr?.trim() || null };
}

/** 渠道页那几个筛选，加上「主渠道」那一项（都是空串 = 没筛） */
export type 主渠道筛选 = { kw: string; attr: string; ownerId: string; active: string; creator?: string; 主?: string };

/**
 * 一个子渠道都没有的主渠道（迁移 118，P-渠道-10 / P-渠道-11）：按主渠道看时各出一行，子渠道数 0、统计全 0，
 * 不然定了负责人、获客方式的主渠道在渠道页上找不到。按主渠道汇总 只并得出有子渠道的，这里补剩下的，接在它后面。
 * 筛选看主渠道自己的：关键词搜名字和属性，属性、负责人精确，状态 on / off，选了某个主渠道就只剩它；
 * 筛了创建人的一个都不出（主渠道不记创建人）。有子 = 全部子渠道（没筛过的）挂着的主渠道 id
 */
export function 只有主渠道的(主渠道们: readonly 主渠道行[], 有子: ReadonlySet<string>, f: 主渠道筛选): 主渠道汇总[] {
  if (f.creator) return [];
  const k = f.kw.trim().toLowerCase();
  return 主渠道们
    .filter((m) =>
      !有子.has(m.id) &&
      (!f.主 || m.id === f.主) &&
      (!k || [m.name, m.attr].some((x) => (x ?? "").toLowerCase().includes(k))) &&
      (!f.attr || m.attr === f.attr) &&
      (!f.ownerId || m.ownerId === f.ownerId) &&
      (!f.active || (f.active === "on") === m.active))
    .map((m) => ({ id: m.id, name: m.name, mainId: m.id, 子渠道数: 0, active: m.active, 历史: 是历史渠道(m.category), ...主归属(m), 统计: 合并统计([]) }));
}
