/**
 * 导入挂渠道写三格（渠道、归属渠道、渠道负责人，apply.ts 渠道格），撤回只比「渠道」一格会把后来改过的负责人一起清掉（T-1605）。
 * 导入时把当时的渠道负责人记在导入行的 before 里；撤回前核后两格还是当时写的那样。
 */
import type { Prisma } from "@/generated/prisma";
import type { 值表 } from "./values";

/** 导入行 before 里的一键（不是字段，撤回按 written 的键取，带不出它） */
export const 当时负责人键 = "_渠道负责人当时";
export const 渠道负责人改过话 = "导入之后改过渠道负责人";

export async function 记当时负责人(tx: Prisma.TransactionClient, 渠道: unknown): Promise<Record<string, string | null>> {
  if (!渠道) return {};
  const ch = await tx.channel.findUnique({ where: { id: String(渠道) }, select: { channelOwnerId: true } });
  return ch ? { [当时负责人键]: ch.channelOwnerId } : {};
}

export const 渠道负责人分不清话 = "分不清渠道负责人是不是人改的";

/** 渠道以前的负责人（改渠道负责人 记在操作日志里的 原负责人）；一个事务里只查一次，不逐行查 */
const 换人记录 = new WeakMap<Prisma.TransactionClient, Promise<Map<string, Set<string>>>>();
async function 查换人记录(tx: Prisma.TransactionClient): Promise<Map<string, Set<string>>> {
  const 出 = new Map<string, Set<string>>();
  const 行们 = await tx.auditLog.findMany({ where: { entity: "Channel", action: "update", detail: { contains: "原负责人" } }, select: { entityId: true, detail: true } });
  for (const r of 行们) {
    let 原: unknown;
    try {
      原 = (JSON.parse(r.detail ?? "") as { 原负责人?: unknown }).原负责人;
    } catch {
      continue;
    }
    if (r.entityId && typeof 原 === "string") 出.set(r.entityId, (出.get(r.entityId) ?? new Set<string>()).add(原));
  }
  return 出;
}

/**
 * 归属渠道不是导入挂的那个、或渠道负责人对不上 = 人改过，返回留下的原因；没改过返回 null。
 * 负责人等于当时记的、或等于渠道现在的负责人（渠道自己换了人、客户跟着换的）都不算。
 * 老批次没记当时的：渠道换过人、客户没跟着变也不算（对上渠道以前任何一位负责人）；哪都对不上的分不清，留下。
 */
export async function 渠道被改过(tx: Prisma.TransactionClient, 客户Id: string, 渠道: string, before: 值表): Promise<string | null> {
  const c = await tx.customer.findUnique({ where: { id: 客户Id }, select: { channelOwnerId: true, attributionChannelId: true } });
  if (!c) return null;
  if (c.attributionChannelId !== 渠道) return 渠道负责人改过话;
  const 记了 = 当时负责人键 in before;
  if (记了 && c.channelOwnerId === before[当时负责人键]) return null;
  const ch = await tx.channel.findUnique({ where: { id: 渠道 }, select: { channelOwnerId: true } });
  if (c.channelOwnerId === ch?.channelOwnerId) return null;
  if (记了) return 渠道负责人改过话;
  let 记录 = 换人记录.get(tx);
  if (!记录) 换人记录.set(tx, (记录 = 查换人记录(tx)));
  return c.channelOwnerId && (await 记录).get(渠道)?.has(c.channelOwnerId) ? null : 渠道负责人分不清话;
}
