/** 渠道列表的余额（T-1135）：投入读一趟按渠道分组，起算条件同「当前投入」；低 = 低于这个渠道自己的提醒线 */
import { 包库 } from "@/lib/pack-db";
import { 投入起算条件读 } from "@/lib/enterprise/stats-start";
import { 渠道余额, 余额预警 } from "@/packs/channels/lib/channel-stats";
import type { 余额格 } from "@/packs/channels/ui/channel-row";

const prisma = 包库("渠道");

export async function 读渠道余额们(渠道们: { id: string; balanceLine: number | null; balanceLineCurrency: string | null }[]): Promise<Map<string, 余额格[]>> {
  const 行 = await prisma.entChannelInvest.findMany({ where: { ...(await 投入起算条件读()) }, select: { channelId: true, amount: true, currency: true, kind: true, date: true } });
  const 组 = new Map<string, typeof 行>();
  for (const x of 行) (组.get(x.channelId) ?? 组.set(x.channelId, []).get(x.channelId)!).push(x);
  return new Map(渠道们.map((c) => {
    const 它 = 组.get(c.id) ?? [];
    const 低 = new Set(余额预警(它, c.balanceLine, c.balanceLineCurrency).map((x) => x.币种));
    return [c.id, 渠道余额(它).map((x) => ({ ...x, 低: 低.has(x.币种) }))];
  }));
}
