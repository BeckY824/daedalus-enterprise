/** 判「还要不要办」的几个小函数：底座和各包共用 */
import type { 消息现况, 判料 } from "@/lib/pack-slots";

export const 只看: 消息现况 = { 态: "只看" };
export const 要办: 消息现况 = { 态: "要办" };
export const 已办 = (话: string): 消息现况 => ({ 态: "已办", 话 });
export const 问号 = (n: number) => Array.from({ length: n }, () => "?").join(",");

/** 一张状态表：还停在待办状态 = 要办；别的状态 = 已办（别人办的统一说「已处理」，自己办的说结果） */
export const 按状态 = (r: { status: string; by?: string | null } | undefined, 待: string, meId: string, 话: Record<string, string> = {}): 消息现况 =>
  !r ? 已办("已处理") : r.status === 待 ? 要办 : 已办(r.by && r.by !== meId ? "已处理" : 话[r.status] ?? "已处理");

/** 发给我的一笔交接现在怎么样：改接手人用的还是同一笔，不再交给我的先认这个，再看状态 */
export const 交接去向 = (h: { status: string; to: string | null | undefined }, meId: string) => (h.to !== meId ? "已改给别人" : h.status);

/** 单件事按状态表判 */
export const 单状态 = (判: 判料["判"], 状: 判料["状"], meId: string) => (事: string, t: string, 待: string, 话: Record<string, string> = {}) => 判(事, (x) => {
  const 批 = 状(t, x.件);
  const r = 批.find((y) => y.s === 待) ?? 批[0];
  return 按状态(r && { status: r.s ?? "", by: r.by }, 待, meId, 话);
});
