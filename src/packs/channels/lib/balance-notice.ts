/**
 * 渠道余额低于提醒线时发一条消息（T-1135）。录一笔、删一笔、改线之后调。
 * 同一次低只发一条：balanceLowAt 空着才条件更新，抢到的才发；不低了清空，下次再低再发。从不抛，不影响录投入
 */
import { 包库 } from "@/lib/pack-db";
import { 读人员 } from "@/lib/pack-read";
import { 读组织 } from "@/lib/enterprise/org";
import { 管理员类别们of } from "@/lib/project-core/org-core";
import { notify } from "@/lib/enterprise/notify";
import { 投入起算条件读 } from "@/lib/enterprise/stats-start";
import { 金额 } from "@/lib/currency";
import { 分段查 } from "@/lib/sql-chunk";
import { 余额预警 } from "@/packs/channels/lib/channel-stats";

const prisma = 包库("渠道");

export async function 查余额提醒(channelId: string): Promise<void> {
  try {
    const c = await prisma.channel.findUnique({ where: { id: channelId }, select: { name: true, channelOwnerId: true, balanceLine: true, balanceLineCurrency: true } });
    if (!c) return;
    const 起算 = await 投入起算条件读();
    const 现在低 = async () => 余额预警(await prisma.entChannelInvest.findMany({ where: { channelId, ...起算 } }), c.balanceLine, c.balanceLineCurrency)[0];
    const 低 = await 现在低();
    if (!低) {
      await prisma.channel.updateMany({ where: { id: channelId, balanceLowAt: { not: null } }, data: { balanceLowAt: null } });
      return;
    }
    const 时刻 = new Date();
    const 抢 = await prisma.channel.updateMany({ where: { id: channelId, balanceLowAt: null }, data: { balanceLowAt: 时刻 } });
    if (!抢.count) return;
    const 放掉 = () => prisma.channel.updateMany({ where: { id: channelId, balanceLowAt: 时刻 }, data: { balanceLowAt: null } });
    // 抢到之后再看一眼：同时有人充了值就不发，标记也放掉
    if (!(await 现在低())) return void (await 放掉());
    const org = await 读组织();
    const 市管 = [...org.成员.keys()].filter((id) => 管理员类别们of(org, id).has("市场管理"));
    const 收 = await 分段查([...new Set([c.channelOwnerId, ...市管])], (段) => 读人员("渠道").user.findMany({ where: { id: { in: 段 }, active: true }, select: { id: true } }));
    const 钱 = (n: number) => 金额(n, 低.币种).replace(/\s/, "");
    const 发了 = await notify(收.map((u) => u.id), {
      kind: "渠道余额",
      title: "渠道余额低于提醒线",
      body: `渠道「${c.name}」余额剩 ${钱(低.合计)}，低于提醒线 ${钱(c.balanceLine!)}，请看要不要充值`,
      link: "/channels",
      key: `channel-low:${channelId}:${时刻.getTime()}`,
    });
    if (!发了) await 放掉(); // 一条都没记上：留给下一次再发
  } catch (e) {
    console.error("渠道余额提醒没发出去", e);
  }
}
