/** 渠道列表的余额（T-1135）：统计那一趟已读好的投入直接用，没在里面的渠道（历史渠道）才补读；按渠道分组，起算条件同「当前投入」；低 = 低于这个渠道自己的提醒线 */
import { 包库 } from "@/lib/pack-db";
import { 分段查 } from "@/lib/sql-chunk";
import { 投入起算条件读 } from "@/lib/enterprise/stats-start";
import { 渠道余额, 余额预警 } from "@/packs/channels/lib/channel-stats";
import type { 余额格 } from "@/packs/channels/ui/channel-row";

const prisma = 包库("渠道");
type 投入行 = { channelId: string; amount: number; currency: string; kind: string | null; date: Date };

export async function 读渠道余额们(渠道们: { id: string; balanceLine: number | null; balanceLineCurrency: string | null }[], 已读: { ids: string[]; 投入们: 投入行[] }): Promise<Map<string, 余额格[]>> {
  const 读过 = new Set(已读.ids), 差 = 渠道们.filter((c) => !读过.has(c.id)).map((c) => c.id);
  const 起算 = 差.length ? await 投入起算条件读() : {};
  const 补 = 差.length ? await 分段查(差, (段) => prisma.entChannelInvest.findMany({ where: { ...起算, channelId: { in: 段 } }, select: { channelId: true, amount: true, currency: true, kind: true, date: true } })) : [];
  const 行: 投入行[] = [...已读.投入们, ...补];
  const 组 = new Map<string, typeof 行>();
  for (const x of 行) (组.get(x.channelId) ?? 组.set(x.channelId, []).get(x.channelId)!).push(x);
  return new Map(渠道们.map((c) => {
    const 它 = 组.get(c.id) ?? [];
    const 低 = new Set(余额预警(它, c.balanceLine, c.balanceLineCurrency).map((x) => x.币种));
    return [c.id, 渠道余额(它).map((x) => ({ ...x, 低: 低.has(x.币种) }))];
  }));
}
