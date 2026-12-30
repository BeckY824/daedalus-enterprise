import { 包库 } from "@/lib/pack-db";
import { 按维汇总, 合同签约额 } from "@/lib/review/metrics";
import { 签约归属人 } from "@/lib/contract-owner";
import { 空显 } from "@/lib/empty-value";
import { 成员选项, dayjs } from "@/lib/utils";
import { 公海名打码 } from "@/lib/enterprise/phone-mask";
import { 带币种, 签约币种, 签约金额, 签约合计 } from "@/lib/money-db";
import type { 币种合计 } from "@/lib/currency";
import { 渠道不进分组统计 } from "@/lib/enterprise/channel-main-core";

/**
 * 「数据」页那两个回看视图（本月 / 本年）的数据。
 *
 * 原来这段在复盘页的 page 里，那一页现在并进了 `/overview`——
 * 三处看数、两个问答框，新用户分不清该去哪儿（见改版方案）。
 * 逻辑一个字没改，只是挪成可以按任意时间段调用：本月传这个月，本年传今年。
 */

export type Bucket = { label: string; amount: number; count: number };
export type Agg = { id: string; name: string; amount: number; count: number };
// 明细行和「按人点进去」放在不引库的那份里：数据页的正文（ReportsView）是客户端组件，要用它挑明细（T-030）
import type { 明细行 } from "@/packs/board/ui/overview/drill";
import { 统计按未收窄范围算 } from "@/lib/enterprise/coach-scope-stats";

const prisma = 包库("看板");
export { 按人明细, type 明细行 } from "@/packs/board/ui/overview/drill";

export type 复盘 = {
  trend: Bucket[];
  /** 按趋势图的横轴刻度分好的明细，key 就是 Bucket.label */
  明细: Record<string, 明细行[]>;
  bySales: Agg[];
  byChannelOwner: Agg[];
  byChannel: Agg[];
  byAttribution: Agg[];
  total: { amount: number; count: number };
  未来: { amount: number; count: number };
  /**
   * 币种（2026-10-03）。上面所有的数只算 `币种` 这一种——图和排行只能用一种钱，不换汇。
   * `币种们` 是这一段里每种币各签了多少，界面上有两种以上才给「按币种看」的切换。
   */
  币种: string;
  币种们: 币种合计[];
};

/** 趋势那张图的横轴按什么切：本月按天，本年按月 */
export type 粒度 = "day" | "month";

export function bucketOf(d: Date, 粒: 粒度) {
  return dayjs(d).format(粒 === "day" ? "MM-DD" : "YYYY-MM");
}

/**
 * 这一段里的每一个刻度，**一个都不能少**。
 *
 * 2026-09-19 报上来的：趋势图只给有签约的那天建桶，9/1、9/5、9/19 各签一单，
 * 横轴上就是三根挨着的柱子——中间那十几个空白的日子根本不在图上，
 * 看起来像天天在签。折线图和柱状图的横轴默认是等距的，缺刻度不是「少画一根」，
 * 是**把时间轴本身压缩了**，读出来的走势是假的。
 *
 * 只铺到今天为止：本月视图的 `to` 是月末，把还没到的日子铺成 0，
 * 会在右边拖出一条一路贴底的长尾，同样是在说一件没发生的事。
 *
 * `to` 是**开区间**——上面那条查询用的是 `lt: to`，刻度必须跟它一致，
 * 否则会在右边多铺一个永远为 0 的刻度（这一版写成 `<=` 时就是这样）。
 */
export function 刻度们(from: Date, to: Date, 粒: 粒度): string[] {
  const 止 = new Date(Math.min(to.getTime(), Date.now()));
  const out: string[] = [];
  let d = dayjs(from);
  // 按月铺时从当月 1 号起步，免得 1 月 31 日 +1 个月跳过 2 月
  if (粒 === "month") d = d.date(1);
  while (d.isBefore(止)) {
    out.push(bucketOf(d.toDate(), 粒));
    d = d.add(1, 粒);
  }
  return out;
}

/** 按实体 id 汇总签约（key 是 id 不是姓名，空的合成一行 __none__，金额大的在前）。算法在复盘口径层 review/metrics.ts 按维汇总 */
export function 按id汇总<C extends { amount: number }>(
  笔们: readonly C[],
  pick: (c: C) => { id: string; name: string } | null,
  空值名: string,
): Agg[] {
  return 按维汇总(笔们.map((c) => ({ amount: c.amount, 维: pick(c) })), 空值名);
}

/** 复盘页签约合计：已按选定币种滤过、签约日不晚于现在的合同，金额相加、数笔数（算法在 review/metrics.ts 合同签约额） */
export function 签约总额(笔们: readonly { amount: number }[]): { amount: number; count: number } {
  const { 笔数, 金额 } = 合同签约额(笔们);
  return { amount: 金额, count: 笔数 };
}

/**
 * `想看` 是界面上选的币种；没选或这一段里没有那种币，就看本位币，本位币也没有就看签得最多的那种。
 */
export const 加载复盘 = (...a: Parameters<typeof 加载复盘内>): ReturnType<typeof 加载复盘内> => 统计按未收窄范围算(() => 加载复盘内(...a));
async function 加载复盘内(from: Date, to: Date, 粒: 粒度, 币: { 想看?: string; 本位币: string } = { 本位币: "CNY" }): Promise<复盘> {
  const 全部 = await prisma.contract.findMany({
    where: { signedAt: { gte: from, lt: to } },
    orderBy: { signedAt: "asc" },
    select: {
      id: true,
      amount: true,
      signedAt: true,
      owner: { select: { salesOwnerId: true, channelOwnerId: true } },
      ...带币种.签约,
      customer: {
        select: {
          id: true,
          name: true,
          pool: { select: { customerId: true } },
          salesOwner: { select: { id: true, name: true, email: true } },
          channelOwner: { select: { id: true, name: true, email: true } },
          channel: { select: { id: true, name: true, main: { select: { category: true } } } },
          attributionChannel: { select: { id: true, name: true, main: { select: { category: true } } } },
          attributionCustomer: { select: { id: true, name: true, pool: { select: { customerId: true } } } },
        },
      },
    },
  });
  const now = new Date();
  const 实际币种 = 签约合计(全部.filter(c => c.signedAt <= now));
  const 币种们 = 签约合计(全部).map(x => ({ ...x, 合计: 实际币种.find(y => y.币种 === x.币种)?.合计 ?? 0 })).sort((a, b) => b.合计 - a.合计);
  const 有 = (码?: string) => !!码 && 币种们.some((x) => x.币种 === 码);
  const 币种 = 有(币.想看) ? 币.想看! : 有(币.本位币) ? 币.本位币 : (币种们[0]?.币种 ?? 币.本位币);
  // 以下全按这一种币算；金额用精确值（外币有分），老签约退回 Contract.amount
  const 本币 = 全部.filter((c) => 签约币种(c) === 币种).map((c) => ({ ...c, amount: 签约金额(c) }));
  const contracts = 本币.filter(c => c.signedAt <= now);
  const 未到 = 本币.filter(c => c.signedAt > now);

  // 业绩算在签约那一刻的负责人头上（排查 B2，lib/contract-owner.ts）
  const 归属 = await 签约归属人(contracts);
  const 签约销售 = 归属.销售;
  const 签约渠道负责人 = 归属.渠道负责人;

  // 先把刻度铺满，再把签约填进去——没有签约的那天是 0，不是「不存在」
  const byBucket = new Map<string, { amount: number; count: number }>(
    刻度们(from, to, 粒).map((k) => [k, { amount: 0, count: 0 }]),
  );
  /**
   * 每一根柱子对应的那几笔。**顺手分好，不另跑一趟查询**——
   * 合同行已经全在手上了，分组是几行代码；为「点开一根柱子」再查一次库，
   * 既慢又可能和图上的数对不上（两次查询之间有人签了一单）。
   */
  const 明细 = new Map<string, 明细行[]>();
  for (const c of contracts) {
    const k = bucketOf(c.signedAt, 粒);
    const cur = byBucket.get(k) ?? { amount: 0, count: 0 };
    byBucket.set(k, { amount: cur.amount + c.amount, count: cur.count + 1 });
    const 行 = 明细.get(k) ?? [];
    行.push({
      id: c.id,
      学员: 公海名打码(c.customer.name, !!c.customer.pool),
      学员id: c.customer.id,
      金额: c.amount,
      日期: c.signedAt.toISOString(),
      销售: 空显(签约销售(c)?.name),
      销售id: 签约销售(c)?.id ?? null,
      渠道负责人id: 签约渠道负责人(c)?.id ?? null,
    });
    明细.set(k, 行);
  }

  /**
   * 按维度汇总。
   *
   * **key 必须是实体 id，不能是姓名。** 成员姓名和学员姓名都允许重复，
   * 按姓名分组会把两个不同的人的签约累加进同一行——报表读数直接错，
   * 而且看不出任何异常，没人会来报这个错。
   */
  type 维度项 = { id: string; name: string } | null;
  const agg = (pick: (c: (typeof contracts)[number]) => 维度项, 空值名: string) => 按id汇总(contracts, pick, 空值名);

  /**
   * 成员维度：撞名的把登录名带出来，口径与各处负责人下拉一致。
   * 分组已经按 id 分开了，这一步只解决「两行都叫张三，不知道哪行是谁」。
   */
  const 成员agg = (
    pick: (c: (typeof contracts)[number]) => { id: string; name: string; email: string } | null,
    空值名: string,
  ) => {
    const 成员 = new Map<string, { id: string; name: string; email: string }>();
    for (const c of contracts) {
      const e = pick(c);
      if (e) 成员.set(e.id, e);
    }
    const 标签 = new Map(成员选项([...成员.values()]).map((o) => [o.value, o.label]));
    return agg(pick, 空值名).map((r) => ({ ...r, name: 标签.get(r.id) ?? r.name }));
  };

  return {
    trend: [...byBucket.entries()].map(([label, v]) => ({ label, ...v })),
    明细: Object.fromEntries(明细),
    bySales: 成员agg(签约销售, "—"),
    byChannelOwner: 成员agg(签约渠道负责人, "无渠道负责人"),
    // 历史渠道（E-1186）不进按渠道的排名；total、未来等不按渠道分组的总数照常含它们
    byChannel: 按id汇总(contracts.filter((c) => !渠道不进分组统计(c.customer.channel)), (c) => c.customer.channel, "无渠道"),
    byAttribution: 按id汇总(contracts.filter((c) => !渠道不进分组统计(c.customer.attributionChannel)), (c) => {
      const a = c.customer.attributionCustomer;
      return c.customer.attributionChannel ?? (a ? { id: a.id, name: 公海名打码(a.name, !!a.pool) } : null);
    }, "无归属"),
    未来: { amount: 未到.reduce((s, c) => s + c.amount, 0), count: 未到.length },
    total: 签约总额(contracts),
    币种,
    币种们,
  };
}
