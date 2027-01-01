/**
 * T-1736：公海同名查到的那几位里，哪些是本人退回（或从本人名下收回）、还在冷却期、领不了的。
 * 判冷却只走现成的 客户收回事件们 + 冷却挡（同领取那一步的闸），这里只把结果写成一句话。只看本人的留痕，不露别人退回的事。
 */
import { beijingDay } from "@/lib/business-clock";
import { 能力 } from "@/lib/capability";
import { prisma } from "@/lib/prisma";
import { 冷却挡 } from "@/lib/biz-core/return-cooldown";
import { 客户收回事件们, 读冷却设置 } from "@/lib/biz-core/return-cooldown-db";

/** 客户 id → 「这位是你退回的，X 月 X 日起可以领」；不在 Map 里的 = 本人能领 */
export async function 本人冷却话们(我: string, 客户ids: readonly string[], 现在: Date = new Date()): Promise<Map<string, string>> {
  const 出 = new Map<string, string>();
  if (!能力("customer-pool") || !客户ids.length) return 出;
  const 设置 = await 读冷却设置();
  const 事件们 = await 客户收回事件们(prisma, 客户ids, 我);
  for (const [id, 事件] of 事件们) {
    const 挡 = 冷却挡({ 类: "客户", 事件 }, 我, 现在, 设置);
    if (!挡) continue;
    const 方式 = 事件.find((e) => e.人 === 我 && e.at.getTime() === 挡.收回时刻.getTime())?.方式;
    const 怎么 = 方式 === "自己放" ? "你退回的" : 方式 === "系统收回" ? "系统从你名下收回的" : "从你名下收回的";
    出.set(id, `这位是${怎么}，${哪天能领(现在, 挡.剩余天数)}`);
  }
  return 出;
}

/** 剩余天数是北京自然日；null = 永久 */
function 哪天能领(现在: Date, 剩余天数: number | null): string {
  if (剩余天数 === null) return "不能再领回来";
  const [, 月, 日] = beijingDay(new Date(现在.getTime() + 剩余天数 * 86400000)).split("-").map(Number);
  return `${月} 月 ${日} 日起可以领`;
}
