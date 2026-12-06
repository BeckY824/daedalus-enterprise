/**
 * 冷项目分档提醒（M-公海-22 / 26 / 44）：项目没动静满「抄上级」天（默认 120）起抄直属上级，满「推总管理」天（默认 210）起推条线总管理裁决。
 * 只出行、不发：每天 08:00 那一遍三态每日汇总（tri-state-notice.ts 发三态提醒）并进同一条，一人一天一条（M-公海-26）；没有自己的水位和表，
 * 每天按当天的事实现算，同一项目同一档一天只进一行；清冷（记了挂项目的沟通 / 换节点）后下一天算不出来，自然停。
 * 发给项目当前负责人那一层不在这里（负责人那条另算）；负责人停用了，上级照 T12 找他停用前的直属上级（tri-state-people.ts）。
 * 天数用组织规则里的配置值（含端点 >=，M-公海-41）。只在项目能力开着、客户活跃时有（冷项目只在客户活跃时标）。
 */
import { prisma } from "@/lib/prisma";
import { 能力, 能力表 } from "@/lib/capability";
import type { 组织规则 } from "@/lib/project/org-rules";
import { 默认三态规则 } from "@/lib/project/org-rules";
import type { 组织 } from "./org";
import { 通知里的客户名 } from "./notice-mask";
import { 读冷项目 } from "./tri-state-detail";
import { 分批, 离职交接中的 } from "./tri-state-db";
import { 找条线总管理, 找直属上级 } from "./tri-state-people";

/** 一行：某位客户名下、同一位负责人的几个冷项目（同一档） */
export type 冷项目行 = { 客户名: string; 负责人: string; 数: number; 天: number };
export type 冷项目收件 = { 上级: 冷项目行[]; 总管: 冷项目行[] };

/** 算今天每个收件人该收的冷项目行（项目能力关着 / 没有冷项目 = 空 Map）。规则里没有冷项目那块（老记号）按默认 */
export async function 冷项目分档(org: 组织, 规则: 组织规则, 现在: Date): Promise<Map<string, 冷项目收件>> {
  const 出 = new Map<string, 冷项目收件>();
  if (!能力(能力表.项目)) return 出;
  const 档 = 规则.三态.冷项目 ?? 默认三态规则.冷项目;
  const 项目们 = await prisma.project.findMany({
    where: {
      phase: { in: ["线索", "商机"] }, result: null, pooledAt: null, deletedAt: null, ownerId: { not: "" },
      customer: { deletedAt: null, pool: { is: null }, poolInvalidAt: null, entClock: { is: { state: "活跃" } } },
    },
    select: { id: true, ownerId: true, customerId: true, customer: { select: { id: true, name: true, shortName: true, customerNo: true, bizLine: true } } },
  });
  if (!项目们.length) return 出;
  const 挂起 = await 离职交接中的(prisma, [...new Set(项目们.map((p) => p.customerId))]);
  const 天们: Record<string, number> = {};
  for (const 批 of 分批(项目们.filter((p) => !挂起.has(p.customerId)).map((p) => p.id), 300)) Object.assign(天们, await 读冷项目(批, 现在));
  // 客户 + 负责人 + 档：同一位客户同一位负责人的合成一行，天数取最久的
  const 行们 = new Map<string, { 行: 冷项目行; 线: string | null }>();
  for (const p of 项目们) {
    const 天 = 天们[p.id];
    if (天 === undefined || 天 < 档.抄上级) continue;
    const k = `${p.customerId}\n${p.ownerId}`;
    const 有 = 行们.get(k);
    if (有) { 有.行.数++; 有.行.天 = Math.max(有.行.天, 天); continue; }
    行们.set(k, { 行: { 客户名: 通知里的客户名(p.customer), 负责人: p.ownerId, 数: 1, 天 }, 线: p.customer.bizLine });
  }
  const 取 = (u: string) => { let s = 出.get(u); if (!s) { s = { 上级: [], 总管: [] }; 出.set(u, s); } return s; };
  for (const { 行, 线 } of 行们.values()) {
    const 总管们 = 行.天 >= 档.推总管理 ? 找条线总管理(org, 线, 行.负责人) : [];
    for (const u of 总管们) 取(u).总管.push(行);
    for (const u of 找直属上级(org, 线, 行.负责人)) if (!总管们.includes(u)) 取(u).上级.push(行);
  }
  return 出;
}

/** 汇总正文里的行（文案对齐三态每日汇总：「客户名」…，负责人 X）；上级那档抄送、总管理那档需裁决 */
export function 冷项目行文字(行: 冷项目行, 档: "上级" | "总管", 名: (id: string) => string, 天数: { 抄上级: number; 推总管理: number }): string {
  const 说 = 档 === "总管" ? `需裁决` : `抄送你`;
  const 满 = 档 === "总管" ? 天数.推总管理 : 天数.抄上级;
  return `「${行.客户名}」有 ${行.数} 个冷项目超过 ${满} 天没动静（${说}），负责人 ${名(行.负责人)}`;
}
