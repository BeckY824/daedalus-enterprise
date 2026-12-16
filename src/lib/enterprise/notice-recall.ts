/**
 * 撤销后收回「改给了别人」类通知（T-0443，同 notice-sources.ts 里 收回分给你通知 / 收回自动分配通知 的做法：只收未读的，已读的不动）。
 * 单独一个文件：notice-sources.ts 已经很长。键的写法在 notice-sources.ts 的 改负责人通知（owner-change）和 市场改分通知（market-reassign）。
 */
import { prisma } from "@/lib/prisma";
import { 撤销时限毫秒 } from "@/lib/owner-log-db";

/** 同 notice-sources.ts 的 稳：库错只记日志不抛（撤销主流程不能因为收通知失败而报错）；通知行只有企业版才有，非企业版自然查不到 */
async function 稳收回(名: string, 做: () => Promise<unknown>): Promise<void> {
  try {
    await 做();
  } catch (e) {
    console.warn(`[通知] ${名}没收回：`, e instanceof Error ? e.message : e);
  }
}

/**
 * 撤销转让后，收回原负责人那条还没读的「名下客户改给了别人」（改负责人通知，键 `owner-change:<这批客户 id 排序>:<原负责人>:<分钟>`）：
 * 只认这一批 id + 这位原负责人；撤销时限内最近一条，已读不动；从不抛。
 * 这个键是 T-0443 起才有：之前发出去的同类通知没有键，认不出是哪一次的，不收（留着，当事人自己点已读）；飞书已推出去的收不回
 */
export async function 收回改负责人通知(原负责人: string, customerIds: readonly string[], 现在: Date = new Date()): Promise<number> {
  const ids = [...new Set(customerIds)];
  if (!原负责人 || !ids.length) return 0;
  let 收回 = 0;
  await 稳收回("撤销后收回改负责人通知", async () => {
    const 近 = await prisma.entNotice.findFirst({
      where: { userId: 原负责人, kind: "交接", createdAt: { gte: new Date(现在.getTime() - 撤销时限毫秒) }, dedupeKey: { startsWith: `owner-change:${[...ids].sort().join(",").slice(0, 400)}:${原负责人}:` } },
      orderBy: { createdAt: "desc" }, select: { id: true },
    });
    if (近) 收回 = (await prisma.entNotice.deleteMany({ where: { id: 近.id, readAt: null } })).count;
  });
  return 收回;
}

/**
 * 撤销转让 / 撤销自动分配后，收回市场管理改分发给原负责人和他直属上级的「改分给了别人」（市场改分通知，键 `market-reassign:<id 们>:<收件人>:<分钟>`）：
 * 收件人不止一位、各人那条里的 id 可能只是这批的一部分，所以按键里的 id 全落在这次撤销的 id 里认；每位收件人撤销时限内最近一条、未读才删；从不抛。
 * 键本来就有，生效前发的也收得到；飞书已推出去的收不回
 */
export async function 收回市场改分通知(ids: readonly string[], 现在: Date = new Date()): Promise<number> {
  const 集 = new Set(ids.filter(Boolean));
  if (!集.size) return 0;
  let 收回 = 0;
  await 稳收回("撤销后收回市场改分通知", async () => {
    const 行们 = await prisma.entNotice.findMany({
      where: { kind: "分配", createdAt: { gte: new Date(现在.getTime() - 撤销时限毫秒) }, dedupeKey: { startsWith: "market-reassign:" } },
      orderBy: { createdAt: "desc" }, select: { id: true, userId: true, dedupeKey: true, readAt: true },
    });
    const 已有 = new Set<string>();
    const 删: string[] = [];
    for (const r of 行们) {
      const 键ids = (r.dedupeKey ?? "").split(":")[1]?.split(",").filter(Boolean) ?? [];
      if (!键ids.length || !键ids.every((x) => 集.has(x)) || 已有.has(r.userId)) continue;
      已有.add(r.userId); // 最近一条已读就不动，不往前翻更早的
      if (!r.readAt) 删.push(r.id);
    }
    for (const id of 删) 收回 += (await prisma.entNotice.deleteMany({ where: { id, readAt: null } })).count;
  });
  return 收回;
}
