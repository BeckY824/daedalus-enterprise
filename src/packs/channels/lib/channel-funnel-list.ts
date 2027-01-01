/**
 * 渠道漏斗「商机」「订单」点开的名单（T-1096）：和看板数的是同一批项目、同一套到达时间（看板项目们 + 商机时间 / 订单时间），
 * 只列看的人在项目列表或公海页里看得到的；两边都列不出的不给，也不说有几个。客户名露不露、打码照项目列表。
 */
import { 包库 } from "@/lib/pack-db";
import { 读项目 } from "@/lib/pack-read";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 看得到的客户 } from "@/lib/biz-core/visible-customers";
import { 露客户 } from "@/lib/project-core/db";
import { 客户显名 } from "@/lib/biz-core/customer-title";
import { 公海名打码 } from "@/lib/biz-core/phone-mask";
import { 名字打码器 } from "@/lib/biz-core/name-mask";
import { 读日期段, 日期段界 } from "@/lib/custom-date-range";
import { 取渠道底 } from "@/packs/channels/lib/channel-stats-db";
import { 看板项目们 } from "@/packs/channels/lib/channel-dash-db";
import { 渠道不进分组统计 } from "@/lib/biz-core/channel-main-core";
import { 周期们, 自定义, 看板各档, 商机时间, 订单时间, type 档 } from "@/packs/channels/lib/channel-dash";

const prisma = 包库("渠道");

export type 漏斗层 = "商机" | "订单";
export type 漏斗名单参数 = { channelIds: string[]; 层: 漏斗层; 期: 档; from?: string; to?: string };
export type 漏斗名单行 = { id: string; 项目名: string; 客户名: string | null; 阶段: string; 到达: string; 公海: boolean };

export async function 读漏斗名单(me: { id: string }, 参: 漏斗名单参数, 今: Date = new Date()): Promise<漏斗名单行[]> {
  const 要 = Array.isArray(参?.channelIds) ? 参.channelIds.filter((x): x is string => typeof x === "string" && !!x) : [];
  if (!要.length || (参.层 !== "商机" && 参.层 !== "订单") || ![...周期们, 自定义].includes(参.期)) return [];
  const 渠道们 = await 分段查(要, (段) => prisma.channel.findMany({ where: { id: { in: 段 } }, select: { id: true, main: { select: { category: true } } } }));
  const ids = new Set(渠道们.filter((c) => !渠道不进分组统计(c)).map((c) => c.id));
  const 区间 = 参.期 === 自定义 ? 日期段界(读日期段(参.from, 参.to)) : null;
  const 这档 = 看板各档(今, 区间).find(([k]) => k === 参.期);
  if (!ids.size || !这档) return [];
  const [, 起, 止] = 这档;
  const 时间 = 参.层 === "商机" ? 商机时间 : 订单时间;
  const 中 = new Map<string, { 到达: number; 公海: boolean }>();
  for (const p of 看板项目们(await 取渠道底([...ids], me))) {
    const t = 时间(p)?.getTime();
    if (p.名单 && p.channelId && ids.has(p.channelId) && t !== undefined && t >= 起 && t <= 止) 中.set(p.id, { 到达: t, 公海: p.名单 === "公海" });
  }
  // 能列谁上面已经按看的人定好了，这里只按这些 id 取名字
  const 行 = await 看全部(() => 分段查([...中.keys()], (段) => 读项目("渠道").project.findMany({ where: { id: { in: 段 } },
    select: { id: true, name: true, phase: true, ownerId: true, pooledAt: true, customerId: true, customer: { select: { name: true, shortName: true, customerNo: true, pool: { select: { customerId: true } } } } },
  })));
  const 可见 = await 看得到的客户(行.map((p) => p.customerId));
  const 打 = await 名字打码器(me.id); // T-1099：服务端动作出口，页面整页打码套不到
  return 行
    .map((p) => ({ p, ...中.get(p.id)! }))
    .sort((a, b) => b.到达 - a.到达 || a.p.id.localeCompare(b.p.id))
    .map(({ p, 到达, 公海 }) => ({
      id: p.id,
      项目名: 打.名(公海名打码(p.name, !!p.customer.pool), p.customerId),
      客户名: 露客户(me, p, 可见) ? 打.名(公海名打码(客户显名({ id: p.customerId, ...p.customer }), !!p.customer.pool), p.customerId) : null,
      阶段: p.phase,
      到达: new Date(到达).toISOString(),
      公海,
    }));
}
