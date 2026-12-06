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
import { 找直属上级, 本人在职 } from "./tri-state-people";
import type { 组织 } from "./org-core";

export const 待认领提醒开关key = "enterprise.pending_claim_remind.on";
export const 待认领提醒起点key = "enterprise.pending_claim_remind.since";
/** 钟上扫的水位：上一次扫成的北京日 */
export const 待认领提醒水位key = "enterprise.pending_claim_remind.day";

export const 提醒天数 = 14;
export const 上抛天数 = 28;
export const 再提间隔 = 7;
export const 提醒时刻 = { 时: 8, 分: 0 } as const;

/** 项目页筛选「待认领」的地址栏参数：pc=1 只看待认领，pc=14 只看待认领超 14 天 */
export const 待认领筛参数 = "pc";
export const 待认领筛名 = "待认领";
export const 待认领筛选项: readonly { value: string; label: string }[] = [
  { value: "", label: "全部" },
  { value: "1", label: "待认领" },
  { value: String(提醒天数), label: `待认领超 ${提醒天数} 天` },
];
export const 认待认领筛 = (v: unknown): "" | "1" | "14" => (v === "1" ? "1" : v === String(提醒天数) ? "14" : "");

/** 起算时刻：存量从打开时刻起算；打开后才建的从建档时刻起算（两者取晚） */
export const 起算时刻 = (建于: Date, 打开: Date): Date => (建于.getTime() > 打开.getTime() ? 建于 : 打开);

const 日序 = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;

/** 北京日历日满了几天 */
export function 满几天(起: Date, 现在: Date): number {
  return Math.round(日序(beijingDay(现在)) - 日序(beijingDay(起)));
}

/** 满 14 天当天，之后每满 7 天（21、28、35……）：今天这个项目要不要触发一次提醒 */
export const 今天命中 = (天数: number): boolean => 天数 >= 提醒天数 && (天数 - 提醒天数) % 再提间隔 === 0;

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
