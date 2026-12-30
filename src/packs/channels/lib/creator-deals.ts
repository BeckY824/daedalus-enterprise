/**
 * 渠道看板「创建人成交」那张表的纯函数（T-1477）：服务端给底数，界面按列表筛出来的渠道和看板的档合。
 * 归属按项目创建人；算不算个人见 tenure.ts。不算个人的合成一行「离职前建的线索（不计个人）」。
 * 看不到的项目不逐笔给：单数合到同事行，金额只合到渠道这一层（下发时就不带同事，免得拆出单笔）；看不到业绩的同事在服务端并成「其他同事」。
 */
import { 按币种合计 } from "@/lib/money-sum";
import type { 币种合计 } from "@/packs/channels/lib/channel-stats";
import type { 档 } from "@/packs/channels/lib/channel-dash";

export const 离职前行名 = "离职前建的线索（不计个人）";

/** 看的人看不到业绩的同事并成这一个「创建人」 */
export const 其他同事id = "其他同事";

/** 看得到的项目才逐笔给 */
export type 创成单 = {
  id: string;
  channelId: string;
  creatorId: string;
  /** 算创建人自己的 */
  个人: boolean;
  名: string;
  成交时刻: string;
  /** 看的人看不到金额的单子整个不带这一项 */
  钱?: { amount: number; currency: string; 别币?: { 币种: string; 数: number }[] };
};
/** 看不到的项目，按 渠道 × 创建人 × 是否个人 合好：几单、其中几单金额被遮。不带金额 */
export type 创成合单 = { channelId: string; creatorId: string; 个人: boolean; 单数: number; 遮: number };
/** 看不到的项目里金额没被遮的那些，按渠道合好，只进合计行 */
export type 创成暗钱 = { channelId: string; 钱: 币种合计[] };
/** [算个人的线索数, 不算个人的线索数, 其中没成交的] */
export type 线索格 = [number, number, number];
export type 创成底 = {
  人: Record<string, { name: string; 停用: boolean }>;
  单: Record<string, 创成单>;
  档: Partial<Record<档, { 线索: Record<string, Record<string, 线索格>>; 单: string[]; 合单: 创成合单[]; 暗钱: 创成暗钱[] }>>;
};

/** 钱 = null：这一行有单子但没有一单的金额能算进来；部分 = 有几单金额没算进这一行 */
export type 创成行 = { id: string; 名: string; 线索: number; 单: number; 钱: 币种合计[] | null; 部分?: true };
export type 创成表 = {
  行: 创成行[];
  /** 单们 = 看得到的逐笔；看不到 = 另有几单 */
  离前: (创成行 & { 单们: 创成单[]; 看不到: number; 没成交: { id: string; 名: string; 数: number }[] }) | null;
  合计: 创成行;
};

/** 一行的单数和金额：逐笔的 + 合好的。暗钱只有合计行给；同事行不给，合好的那些单金额不算进来 */
const 单钱 = (单们: 创成单[], 合们: 创成合单[], 暗钱?: 创成暗钱[]): Pick<创成行, "单" | "钱" | "部分"> => {
  const 单 = 单们.length + 合们.reduce((n, x) => n + x.单数, 0);
  const 缺 = 单们.filter((d) => !d.钱).length + 合们.reduce((n, x) => n + (暗钱 ? x.遮 : x.单数), 0);
  if (单 && 缺 === 单) return { 单, 钱: null, ...(暗钱 ? {} : { 部分: true as const }) };
  const 钱 = 按币种合计([
    ...单们.flatMap((d) => (d.钱 ? [d.钱] : [])),
    ...(暗钱 ?? []).flatMap((x) => x.钱.map((y) => ({ amount: y.合计, currency: y.币种 }))),
  ]);
  return { 单, 钱, ...(缺 ? { 部分: true as const } : {}) };
};

export const 人名 = (底: 创成底, id: string) => {
  if (id === 其他同事id) return 其他同事id;
  const u = 底.人[id];
  return u ? `${u.name}${u.停用 ? "（已停用）" : ""}` : "（账号已删除）";
};

export function 算创成表(底: 创成底, 期: 档, 渠道ids: ReadonlySet<string>): 创成表 {
  const 这档 = 底.档[期];
  const 单们 = (这档?.单 ?? []).map((id) => 底.单[id]).filter((d) => 渠道ids.has(d.channelId))
    .sort((a, b) => b.成交时刻.localeCompare(a.成交时刻) || a.id.localeCompare(b.id));
  const 个 = new Map<string, number>();
  const 没成 = new Map<string, number>();
  let 离线索 = 0;
  for (const [渠道, 格们] of Object.entries(这档?.线索 ?? {})) {
    if (!渠道ids.has(渠道)) continue;
    for (const [人, [n, 离, 未]] of Object.entries(格们)) {
      if (n) 个.set(人, (个.get(人) ?? 0) + n);
      离线索 += 离;
      if (未) 没成.set(人, (没成.get(人) ?? 0) + 未);
    }
  }
  const 合们 = (这档?.合单 ?? []).filter((x) => 渠道ids.has(x.channelId));
  const 个单 = new Map<string, 创成单[]>();
  for (const d of 单们) if (d.个人) (个单.get(d.creatorId) ?? 个单.set(d.creatorId, []).get(d.creatorId)!).push(d);
  const 个合 = new Map<string, 创成合单[]>();
  for (const x of 合们) if (x.个人) (个合.get(x.creatorId) ?? 个合.set(x.creatorId, []).get(x.creatorId)!).push(x);
  const 行 = [...new Set([...个.keys(), ...个单.keys(), ...个合.keys()])]
    .map((id): 创成行 => ({ id, 名: 人名(底, id), 线索: 个.get(id) ?? 0, ...单钱(个单.get(id) ?? [], 个合.get(id) ?? []) }))
    // 「其他同事」排最后
    .sort((a, b) => Number(a.id === 其他同事id) - Number(b.id === 其他同事id) || b.单 - a.单 || b.线索 - a.线索 || a.名.localeCompare(b.名, "zh-CN"));
  const 离单 = 单们.filter((d) => !d.个人);
  const 离合 = 合们.filter((x) => !x.个人);
  const 看不到 = 离合.reduce((n, x) => n + x.单数, 0);
  const 离前 = 离线索 || 离单.length || 看不到
    ? {
        id: "", 名: 离职前行名, 线索: 离线索, ...单钱(离单, 离合), 单们: 离单, 看不到,
        没成交: [...没成].map(([id, 数]) => ({ id, 名: 人名(底, id), 数 })).sort((a, b) => b.数 - a.数 || a.名.localeCompare(b.名, "zh-CN")),
      }
    : null;
  return {
    行,
    离前,
    合计: { id: "合计", 名: "合计", 线索: 行.reduce((n, r) => n + r.线索, 离线索), ...单钱(单们, 合们, (这档?.暗钱 ?? []).filter((x) => 渠道ids.has(x.channelId))) },
  };
}
