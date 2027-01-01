/**
 * 待认领提醒（E-885）的纯函数：口径和天数。不碰库、不碰 prisma（界面、单测都能引）。
 *
 * - 开关默认关；打开时记下「打开时刻」（Setting，运行时取 Date.now()），存量待认领从打开时刻起算，不往回推；
 *   打开之后才建的项目从它的建档时刻起算（系统不记「变成待认领」的时刻，建档时刻是能取到的最晚近似）。
 * - 满 14 天提醒本人，之后每满 7 天再提一次；满 28 天仍没动，同样抄给直属上级。只提醒，不改归属、不进公海、不算持有。
 * - 渠道运营名下的发给市场管理（找不到市场管理时退回他的直属上级）；销售管理名下照常提醒本人，行文字写「请跟进或分下去」。
 * - 天数按北京日历日算（和别的钟上提醒一致）。
 */
import { beijingDay } from "@/lib/business-clock";
import { 找直属上级, 本人在职 } from "@/lib/biz-core/tri-state-people";
import type { 组织 } from "@/lib/project-core/org-core";
import { 早间提醒时刻 } from "@/lib/biz-core/morning-notice-time";

export const 待认领提醒开关key = "enterprise.pending_claim_remind.on";
export const 待认领提醒起点key = "enterprise.pending_claim_remind.since";
/** 钟上扫的水位：上一次扫成的北京日 */
export const 待认领提醒水位key = "enterprise.pending_claim_remind.day";

export const 提醒天数 = 14;
export const 上抛天数 = 28;
export const 再提间隔 = 7;
export const 提醒时刻 = 早间提醒时刻; // 08:30（T-0672，原 08:00）

/** 项目页筛选「待认领」的地址栏参数：pc=1 只看待认领，pc=14 只看待认领超 14 天 */
export const 待认领筛参数 = "pc";
export const 待认领筛名 = "待认领";
export const 待认领筛选项: readonly { value: string; label: string }[] = [
  { value: "", label: "全部" },
  { value: "1", label: "待认领" },
  { value: String(提醒天数), label: `待认领超 ${提醒天数} 天` },
];
/** 「待认领超 14 天」只在提醒开关开着时认（关着当没填）；「待认领」（pc=1）不随开关 */
export const 认待认领筛 = (v: unknown, 提醒开着: boolean): "" | "1" | "14" => (v === "1" ? "1" : v === String(提醒天数) && 提醒开着 ? "14" : "");
/** 筛选下拉的选项：开关关着时收起「待认领超 14 天」 */
export const 待认领筛选项of = (提醒开着: boolean) => 待认领筛选项.filter((o) => 提醒开着 || o.value !== String(提醒天数));

/** 起算时刻：存量从打开时刻起算；打开后才建的从建档时刻起算（两者取晚） */
export const 起算时刻 = (建于: Date, 打开: Date): Date => (建于.getTime() > 打开.getTime() ? 建于 : 打开);

const 日序 = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;

/** 北京日历日满了几天 */
export function 满几天(起: Date, 现在: Date): number {
  return Math.round(日序(beijingDay(现在)) - 日序(beijingDay(起)));
}

/** 距上次水位日隔了几天（北京日）；没有水位 = 1（只算今天） */
export function 隔几天(水位日: string | null, 今: string): number {
  if (!水位日) return 1;
  const n = Math.round(日序(今) - 日序(水位日));
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

/**
 * 补扫间隔封顶（有真实水位时）：水位落后 7 天及以上（钟停摆、项目能力关过、被视图跳过等）时，间隔 >= 7 会让 (天 - 间隔, 天] 必然跨过每条记录的某个 7 天坎，
 * 在档的存量会在恢复当天全部命中。封顶后一次运行只补「最近 6 天内跨过坎」的；封顶保证的是「不永久漏提、同一个坎不重复提」，不保证恢复当天不集中：
 * 存量都从开关打开日起算、相位相同，停摆后恢复当天多数情况下仍是全员命中（每人一条汇总），少数相位整体推迟到次日（并不是只补 6/7）。
 * 坎在窗口外的不丢：水位推进到今天后间隔回到 1，它们在各自下一个坎（起 + 7k，最晚 7 天内）正常命中，不会永远不提。
 * 注意：用户拨「关 → 开」本身不会爆：写待认领提醒开关(true) 重记打开时刻，在途存量从新的打开日重新起算（天 = 0），要再满 14 天才第一次提；
 * 所以不重置水位、只封顶，对「钟停摆」这类不经过开关的落后也有效，且与「首次打开按打开日算」互不干扰（没水位时不封顶，见 补扫间隔）。
 * 两人同时处理同一条：提醒只是站内通知，不改项目、不占位，没有竞态；认领 = 有人记沟通 / 推节点后下一次现算掉出待认领，无写入动作；
 * 两台同时扫的重复由通知 key（pcr:今天:人）去重。
 */
export const 待认领间隔封顶 = 6;

/** 钟上用的补扫间隔：有水位 = 距水位日的天数封顶 6；从没扫过 = 按打开日算（不封顶，打开后头几天没扫到也不漏第 14 天，起算都从打开日起不会爆） */
export function 补扫间隔(水位日: string | null, 打开日: string, 今: string): number {
  return 水位日 ? Math.min(待认领间隔封顶, 隔几天(水位日, 今)) : 隔几天(打开日, 今);
}

/**
 * 补扫：(上次水位日, 今天] 之间有没有跨过 14 + 7k 天（14、21、28、35……）。间隔 = 1 就是「今天恰好满」；
 * 夜扫某天没跑，次日把中间跨过的补发一次（同一个坎只会被一次扫到，水位前进后不重复）
 */
export const 今天命中 = (天数: number, 间隔 = 1): boolean => {
  if (天数 < 提醒天数) return false;
  const 前 = 天数 - Math.max(1, 间隔);
  return 前 < 提醒天数 || Math.floor((天数 - 提醒天数) / 再提间隔) > Math.floor((前 - 提醒天数) / 再提间隔);
};

/** 项目页筛选用：N 天前（含）那个北京日及以前起算的 = 起算时刻 < 这个界；回 [界] */
export function 满N天的界(N: number, 现在: Date): Date {
  const 界日 = new Date((日序(beijingDay(现在)) - N) * 86_400_000);
  // 界日当天 24:00（北京）= 次日 00:00 北京 = 前一日 16:00 UTC
  return new Date(界日.getTime() + 86_400_000 - 8 * 3_600_000);
}

export type 收件 = { 给: string[]; 抄: string[]; 渠运: boolean };

const 角色们of = (org: 组织, id: string) => org.成员.get(id)?.角色们 ?? [];
export const 是渠运 = (org: 组织, id: string): boolean => {
  const 们 = 角色们of(org, id);
  return 们.includes("channel_ops") && !们.includes("sales") && !们.includes("sales_mgr");
};
export const 是销售管理 = (org: 组织, id: string): boolean => 角色们of(org, id).includes("sales_mgr");
export const 市场管理们 = (org: 组织): string[] => [...org.成员.keys()].filter((id) => 角色们of(org, id).includes("marketing_mgr"));

/** 一位负责人名下的待认领，主送谁、满 28 天抄谁 */
export function 谁收(org: 组织, 负责人: string): 收件 {
  if (是渠运(org, 负责人)) {
    const 市 = 市场管理们(org);
    return { 给: 市.length ? 市 : 找直属上级(org, null, 负责人), 抄: [], 渠运: true };
  }
  const 给 = 本人在职(org, 负责人) ? [负责人] : 找直属上级(org, null, 负责人);
  const 抄 = 找直属上级(org, null, 负责人).filter((x) => !给.includes(x));
  return { 给, 抄, 渠运: false };
}
