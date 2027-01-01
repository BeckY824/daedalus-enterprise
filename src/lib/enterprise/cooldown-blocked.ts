/**
 * 批量转让 / 分配被公海转回冷却挡住时说清是哪几位（T-1217）。判定还是 客户冷却问题们，规矩不动。
 * 名字按操作人自己的可见范围查（不包 看全部），号码型的名字照列表打码；有一位他看不到，就只回原来那一句、不给名单。
 */
import { prisma } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 客户显名, 显名列 } from "@/lib/biz-core/customer-title";
import { 号码型名打码 } from "@/lib/pool-phone-mask";
import { 名字打码器 } from "@/lib/biz-core/name-mask";
import { 客户冷却问题们 } from "@/lib/biz-core/return-cooldown-db";

/** 挡住 = 被挡的客户 id：界面拿它给「去掉这 N 位，转其余 M 位」；只选了一位时不带 */
export type 冷却拦下 = { error: string; 挡住?: string[] };

export async function 批量冷却拦(ids: readonly string[], 给: string, 操作人: string, 头: "没转" | "没分", 经上级?: boolean, 点名单位?: boolean): Promise<冷却拦下 | null> {
  const 挡 = await 客户冷却问题们(ids, 给, 操作人, undefined, 经上级);
  const 第一 = 挡.values().next().value;
  if (第一 === undefined) return null;
  if (new Set(ids).size < 2 && !点名单位) return { error: 第一 };
  const 挡住 = [...new Set(ids)].filter((x) => 挡.has(x));
  const 行 = await 分段查(挡住, (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: 显名列 }));
  if (行.length !== 挡住.length) return { error: 第一 };
  // 名字里夹着号码的按看的人打（T-1099）
  const 打 = await 名字打码器(操作人);
  const 名 = new Map(行.map((c) => [c.id, 打.名(号码型名打码(客户显名(c)), c.id)]));
  return { error: `${头}：${挡住.slice(0, 10).map((id) => `${名.get(id)}（${挡.get(id)}）`).join("、")}${挡住.length > 10 ? `等 ${挡住.length} 位` : ""}`, 挡住 };
}
