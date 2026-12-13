/**
 * 选渠道时「常用」前 3 项（T-0252 / T-0280）：本人最近用过的渠道，不加表、不预填，只在选择器里排前面。
 * 数据 = 这个人名下最近的项目来源（Project.channelId，我创建的）和客户来源（Customer.channelId，我负责的），
 * 各取最近 30 条、按时间合在一起、去重取前 3。只在打开新建客户 / 新建项目时算一次，不进列表每行。
 */
import { prisma } from "@/lib/prisma";
import { 是币种 } from "@/lib/currency";
import { 是业务线 } from "@/lib/enterprise/assign-line";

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

/**
 * 本人最近用过的：渠道、国家、币种、业务线（T-0280）。两句查询和原来「常用渠道」那两句是同一对（我创建的项目 / 我负责的客户各最近 30 条），
 * 只是多选了几列、去掉「渠道不为空」的限制（渠道为空的项目照样带币种），不加表、不多一句查询。
 * 同一时刻同一个人的并发调用合成一次（取客户页表单料 里渠道和建档向导各算一遍，原来是两对查询）。
 */
const 在算 = new Map<string, Promise<最近用过>>();
export type 最近用过 = { 渠道: string[]; 国家: string[]; 币种: string[]; 业务线: string[] };
export function 我的最近用过(userId: string): Promise<最近用过> {
  const 已有 = 在算.get(userId);
  if (已有) return 已有;
  const p = 算最近用过(userId).finally(() => 在算.delete(userId));
  在算.set(userId, p);
  return p;
}
async function 算最近用过(userId: string): Promise<最近用过> {
  const [项目们, 客户们] = await Promise.all([
    prisma.project.findMany({ where: { creatorId: userId, deletedAt: null }, orderBy: { createdAt: "desc" }, take: 30, select: { channelId: true, currency: true, bizLine: true, createdAt: true } }),
    prisma.customer.findMany({ where: { salesOwnerId: userId, deletedAt: null }, orderBy: { createdAt: "desc" }, take: 30, select: { channelId: true, addrCountry: true, bizLine: true, createdAt: true } }),
  ]);
  const 合 = [
    ...项目们.map((r) => ({ 渠道: r.channelId, 国家: null, 币种: r.currency, 业务线: r.bizLine, 时: r.createdAt.getTime() })),
    ...客户们.map((r) => ({ 渠道: r.channelId, 国家: r.addrCountry?.trim() || null, 币种: null, 业务线: r.bizLine, 时: r.createdAt.getTime() })),
  ].sort((a, b) => b.时 - a.时);
  return {
    渠道: 前几个不同的(合.map((r) => r.渠道)),
    国家: 前几个不同的(合.map((r) => r.国家)),
    币种: 前几个不同的(合.map((r) => (是币种(r.币种) ? r.币种 : null))),
    业务线: 前几个不同的(合.map((r) => (是业务线(r.业务线) ? r.业务线 : null))),
  };
}

export async function 我的常用渠道ids(userId: string): Promise<string[]> {
  return (await 我的最近用过(userId)).渠道;
}

/** 取完清单顺手标常用；渠道们为空（不是企业版、没渠道）不查库 */
export async function 带常用<T extends { id: string }>(渠道们: readonly T[], userId: string): Promise<(T & { 常用序?: number })[]> {
  if (!渠道们.length) return [...渠道们];
  return 标常用(渠道们, await 我的常用渠道ids(userId));
}
