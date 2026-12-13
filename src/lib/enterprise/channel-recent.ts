/**
 * 选渠道时「常用」前 3 项（T-0252 / T-0280）：本人最近用过的渠道，不加表、不预填，只在选择器里排前面。
 * 数据 = 这个人名下最近的项目来源（Project.channelId，我创建的）和客户来源（Customer.channelId，我负责的），
 * 各取最近 30 条、按时间合在一起、去重取前 3。只在打开新建客户 / 新建项目时算一次，不进列表每行。
 */
import { prisma } from "@/lib/prisma";

export const 常用条数 = 3;

/** 按时间从新到旧的渠道 id（可含空和重复）→ 不同的前几个；空的跳过 */
export function 前几个不同的(按新到旧: readonly (string | null | undefined)[], 条数 = 常用条数): string[] {
  const 出: string[] = [];
  for (const id of 按新到旧) {
    if (!id || 出.includes(id)) continue;
    出.push(id);
    if (出.length >= 条数) break;
  }
  return 出;
}

/** 给渠道清单标上「常用序」（1 起）；清单里没有（停用、历史渠道被挡在外面）的 id 不标，也不补进去 */
export function 标常用<T extends { id: string }>(渠道们: readonly T[], 常用ids: readonly string[]): (T & { 常用序?: number })[] {
  return 渠道们.map((c) => {
    const i = 常用ids.indexOf(c.id);
    return i >= 0 ? { ...c, 常用序: i + 1 } : { ...c };
  });
}

export async function 我的常用渠道ids(userId: string): Promise<string[]> {
  const [项目们, 客户们] = await Promise.all([
    prisma.project.findMany({ where: { creatorId: userId, channelId: { not: null }, deletedAt: null }, orderBy: { createdAt: "desc" }, take: 30, select: { channelId: true, createdAt: true } }),
    prisma.customer.findMany({ where: { salesOwnerId: userId, deletedAt: null, channelId: { not: null } }, orderBy: { createdAt: "desc" }, take: 30, select: { channelId: true, createdAt: true } }),
  ]);
  const 合 = [...项目们, ...客户们].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  return 前几个不同的(合.map((r) => r.channelId));
}

/** 取完清单顺手标常用；渠道们为空（不是企业版、没渠道）不查库 */
export async function 带常用<T extends { id: string }>(渠道们: readonly T[], userId: string): Promise<(T & { 常用序?: number })[]> {
  if (!渠道们.length) return [...渠道们];
  return 标常用(渠道们, await 我的常用渠道ids(userId));
}
