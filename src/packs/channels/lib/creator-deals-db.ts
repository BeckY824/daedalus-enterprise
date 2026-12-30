/**
 * 「创建人成交」那张表的读库部分（T-1477）：项目用看板那一趟读好的 取渠道底，这里只另读在职分段、成员名和成交单的项目名。
 * 全是整表或按段的批量查询，不逐人查。
 * 发给浏览器的只到看的人该看的：看不到的项目单数合到同事行、金额只合到渠道；看不到业绩的同事（能看谁同数据页 看板范围of）换成「其他同事」。
 * 设了「带哪些人」的教练：汇总不收窄、逐笔按收窄后的范围（E-1220）。
 */
import { 包库 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 看板项目们 } from "@/packs/channels/lib/channel-dash-db";
import { 看板各档, 订单时间, type 看板区间 } from "@/packs/channels/lib/channel-dash";
import { 算成交 } from "@/packs/channels/lib/channel-stats";
import { 名单落点, type 渠道底 } from "@/packs/channels/lib/channel-stats-db";
import { 教练收窄中 } from "@/lib/enterprise/coach-scope";
import { 按名单收窄算 } from "@/lib/enterprise/coach-scope-stats";
import { 公海名打码 } from "@/lib/enterprise/phone-mask";
import { 名字打码器 } from "@/lib/enterprise/name-mask";
import { 看板范围of } from "@/lib/project/board-member";
import { 按币种合计 } from "@/lib/money-sum";
import { 读组织 } from "@/lib/enterprise/org";
import { 算不算个人, type 在职段 } from "@/lib/enterprise/tenure";
import { 其他同事id, type 创成单, type 创成合单, type 创成底 } from "@/packs/channels/lib/creator-deals";

const prisma = 包库("渠道");

export async function 读创成底(渠道ids: string[], 今: Date, 区间: 看板区间 | null | undefined, 看的人: { id: string }, 底: Promise<渠道底>): Promise<创成底> {
  const d = await 底;
  const 要 = new Set(渠道ids);
  const 创建人 = new Map(d.行.map((p) => [p.id, p.creatorId]));
  const [段行, 用户们, 组织] = await Promise.all([
    prisma.entTenure.findMany({ select: { userId: true, startAt: true, endAt: true } }),
    prisma.user.findMany({ select: { id: true, name: true, active: true } }),
    读组织(),
  ]);
  const { 全看, 可选 } = 看板范围of(组织, null, 看的人.id);
  const 能看 = 全看 ? null : new Set(可选);
  const 归谁 = (creatorId: string) => (!能看 || 能看.has(creatorId) ? creatorId : 其他同事id);
  // 渠道底 按未收窄范围读；收窄中的教练逐笔另认一遍他现在看得到的
  const 窄 = 教练收窄中(组织, 看的人.id) ? await 按名单收窄算(() => 名单落点(渠道ids, 看的人)) : null;
  const 段 = new Map<string, 在职段[]>();
  for (const x of 段行) (段.get(x.userId) ?? 段.set(x.userId, []).get(x.userId)!).push(x);

  const 项们 = 看板项目们(d).flatMap((p) => {
    if (!p.channelId || !要.has(p.channelId)) return [];
    const creatorId = 创建人.get(p.id)!;
    const t = 订单时间(p);
    const 成交 = t && 算成交(p) ? t : null;
    return [{ p, channelId: p.channelId, creatorId, 成交, 个人: 算不算个人(p.createdAt, 成交, 段.get(creatorId) ?? []) }];
  });

  const 档: 创成底["档"] = {};
  const 单: Record<string, 创成单> = {};
  const 要名: typeof 项们 = [];
  const 钱of = (p: (typeof 项们)[number]["p"]) => ({ amount: p.amount, currency: p.currency, ...(p.别币 ? { 别币: p.别币 } : {}) });
  for (const [期, 起, 止] of 看板各档(今, 区间)) {
    const 在 = (t: Date) => 期 === "全部" || (t.getTime() >= 起 && t.getTime() <= 止);
    const 格: NonNullable<创成底["档"]["全部"]> = { 线索: {}, 单: [], 合单: [], 暗钱: [] };
    const 合 = new Map<string, 创成合单>();
    const 暗 = new Map<string, ReturnType<typeof 钱of>[]>();
    for (const x of 项们) {
      const { p, channelId, creatorId, 成交, 个人 } = x;
      // 补建的不是这段时间新建的，线索数只进「全部」（同看板「总线索」）
      if ((期 === "全部" || !p.补建) && 在(p.createdAt)) {
        const c = ((格.线索[channelId] ??= {})[归谁(creatorId)] ??= [0, 0, 0]);
        if (个人) c[0]++;
        else {
          c[1]++;
          if (!成交) c[2]++;
        }
      }
      if (!成交 || !在(成交)) continue;
      // 看得到 = 点进去在项目列表或公海页找得到（名单 不空）
      if (p.名单 && (!窄 || 窄.列表里.has(p.id) || 窄.公海里.has(p.id))) {
        格.单.push(p.id);
        要名.push(x);
        continue;
      }
      const 头 = { channelId, creatorId: 归谁(creatorId), 个人 };
      const 键 = JSON.stringify(头);
      const h = 合.get(键) ?? 合.set(键, { ...头, 单数: 0, 遮: 0 }).get(键)!;
      h.单数++;
      if (d.遮了.has(p.id)) h.遮++;
      // 金额不跟着同事走：只合到渠道这一层
      else (暗.get(channelId) ?? 暗.set(channelId, []).get(channelId)!).push(钱of(p));
    }
    格.合单 = [...合.values()];
    格.暗钱 = [...暗].map(([channelId, 钱们]) => ({ channelId, 钱: 按币种合计(钱们) }));
    档[期] = 格;
  }

  const 单项 = [...new Map(要名.map((x) => [x.p.id, x])).values()];
  const [名行, 打] = await Promise.all([
    看全部(() => 分段查(单项.map((x) => x.p.id), (一段) => prisma.project.findMany({ where: { id: { in: 一段 } }, select: { id: true, name: true, customerId: true, customer: { select: { pool: { select: { customerId: true } } } } } }))),
    名字打码器(看的人.id),
  ]);
  const 名 = new Map(名行.map((p) => [p.id, 打.名(公海名打码(p.name, !!p.customer.pool), p.customerId)]));

  for (const { p, channelId, creatorId, 成交, 个人 } of 单项) {
    单[p.id] = { id: p.id, channelId, creatorId: 归谁(creatorId), 个人, 名: 名.get(p.id) ?? "", 成交时刻: 成交!.toISOString(), ...(d.遮了.has(p.id) ? {} : { 钱: 钱of(p) }) };
  }
  const 用到 = new Set(项们.map((x) => 归谁(x.creatorId)));
  return { 人: Object.fromEntries(用户们.filter((u) => 用到.has(u.id)).map((u) => [u.id, { name: u.name, 停用: !u.active }])), 单, 档 };
}
