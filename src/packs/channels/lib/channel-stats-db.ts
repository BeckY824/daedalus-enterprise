/**
 * 渠道统计的读库部分（2026-10-29）：取项目和投入，交给 channel-stats.ts 的 算渠道统计。
 *
 * 「项目归哪个渠道」按 channel-stats.ts 的 项目算哪个渠道()：项目来源优先，老项目没填的退回客户来源。
 * 取数时两种都要捞：项目来源在这批渠道里的；项目来源空着、客户来源在这批渠道里的。
 * 项目来源填了别的渠道的，不再因为客户来源算到这里（客户来源只记第一次）。
 *
 * 统计范围（10-30 B2）：这里用的 prisma 带着企业版范围扩展（team-scope.ts → visibility.ts 的 企业版范围），
 * project 查询自动按「按组织看客户」限定——和客户列表是同一个函数，不另写一套：老板、总管理员看全部，
 * 别人只数自己和下属看得见的项目。开关没开时谁都数全部。投入不分人，照旧全数。
 *
 * 转化率要的「起步阶段」「到过阶段」从节点日志（kind = node）取：建项目那条（fromPhase 空）的 toPhase 是起步阶段，
 * 每条的 toPhase 都算到过；口径见 channel-stats.ts 的 算转化()。
 */
import { 看已删 } from "@/lib/biz-core/soft-delete-core";
import { 包库 } from "@/lib/pack-db";
import { 读客户, 读项目 } from "@/lib/pack-read";
import type { Prisma } from "@/generated/prisma";
import { 统计起算条件, 投入起算条件读 } from "@/lib/enterprise/stats-start";
import { 算渠道统计, 项目算哪个渠道, type 统计用渠道, type 统计用项目, type 渠道统计 } from "@/packs/channels/lib/channel-stats";
import { 有规矩 } from "@/lib/house-rules";
import { 字典of } from "@/lib/project-core/stage-dict";
import { 列表里的项目 } from "@/lib/project/list"; import { 公海名单条件 } from "@/lib/biz-core/pool-list-cond";
import { 算分期统计, type 分期统计, type 看板区间 } from "@/packs/channels/lib/channel-dash";
import { 是补建, 不进统计, 补建批次 } from "@/lib/project-core/system-created";
import { 待认领的ids } from "@/lib/project/pending-claim-db";
import { 合计金额, 待核算数, 订单展示金额含来源, 结算金额列 } from "@/lib/project/order-amount";
import { 换合同合计 } from "@/lib/project/contracts-db";
import { 结算开着 } from "@/lib/project-core/settle-switch";
import { 金额遮角色, 项目金额遮, 清订单展示钱 } from "@/lib/project/amount-mask";
import { 权限组织 } from "@/lib/biz-core/org";
import { 统计按未收窄范围算 } from "@/lib/biz-core/coach-scope-stats";
import { 市场判定开着, 读市场判定们 } from "@/lib/enterprise/market-judge";
import { 看全部 } from "@/lib/team-scope";

const prisma = 包库("渠道");

/**
 * 归到这批渠道的项目（两种来源都捞，见文件头）；渠道看板 channel-dash-db.ts 也用这一个。
 * 历史分析回填的项目不算（system-created.ts）：挂在有来源的老客户名下时会按客户来源落进渠道，把「全部」和各档撑大。
 * 仅记录用的（X-147，还停在潜客培育）也不算：为记一条沟通建的，不是渠道带来的线索
 */
export const 渠道项目条件 = (渠道ids: string[], 起算?: Prisma.ProjectWhereInput) => ({
  OR: [{ channelId: { in: 渠道ids } }, { channelId: null, customer: { channelId: { in: 渠道ids } } }],
  // 统计起算日（T-0422）：建档在起算日（北京 0 点）之前的项目不进渠道页的数；没设 = 不加条件，和原来逐个相同
  ...(起算 ?? {}),
  ...不进统计,
});

/**
 * 这批渠道的项目里，看的人点进去在哪看得到（11-11）：项目列表上的（列表里的项目）、公海页渠道名单里的（公海名单条件，和公海页同一句）。
 * 渠道列表的名单和渠道看板 TOP5 都用这一个；不是企业版 / 没带看的人 = null
 */
export async function 名单落点(渠道ids: string[], 看的人?: { id: string }, 起算?: Prisma.ProjectWhereInput): Promise<{ 列表里: Set<string>; 公海里: Set<string> } | null> {
  if (!看的人 || !有规矩("渠道") || 渠道ids.length === 0) return null;
  const [列表里, 公海里] = await Promise.all([
    列表里的项目(看的人, 渠道项目条件(渠道ids, 起算)),
    公海名单条件(看的人, 渠道项目条件(渠道ids, 起算)).then((where) => 读项目("渠道").project.findMany({ where, select: { id: true } })).then((rs) => new Set(rs.map((r) => r.id))),
  ]);
  return { 列表里, 公海里 };
}

/**
 * 渠道页一趟取数（11-18 提速）：项目（带客户来源、线索判定、节点日志）、投入、名单落点各取一趟，
 * 列表统计（读渠道分期统计）和总览看板（channel-dash-db.ts 读看板底数）共用这一份。
 * 原来两边各取一遍：同一批项目、同一句 名单落点（列表里的项目 + 公海名单条件）、同一批投入都读两回，渠道页比别的页慢一截。
 * 节点日志在这里按时间排好（两边都要「头一回」）；返回的对象两边只读，别改
 */
export type 渠道底 = Awaited<ReturnType<typeof 取渠道底>>;
export const 取渠道底 = (...a: Parameters<typeof 取渠道底内>): ReturnType<typeof 取渠道底内> => 统计按未收窄范围算(() => 取渠道底内(...a));
async function 取渠道底内(渠道ids: string[], 看的人?: { id: string }) {
  if (渠道ids.length === 0) return { 行: [], 落点: null, 投入们: [], 起算前有投入: new Set<string>(), 待认领们: new Set<string>(), 遮了: new Set<string>(), 判开: false, 判们: new Map<string, "合格" | "不合格">() };
  // 起算日读的是进程内缓存的设置（settings.ts），不多一句查询
  const 起算 = await 统计起算条件();
  // 投入也按投入日期截（同一个起算日，北京 0 点起算）；没设 = 原样。投入整表读一趟，在内存里分：起算日之前的不进合计，但记下哪些渠道有这类投入（产出比说明要区分）
  const 投入起算 = await 投入起算条件读();
  // 名单（11-11）：企业版带了是谁在看，再取一趟「这些里哪些在他的项目列表上」，界面上每个数点进去对得上、对不上说清差在哪
  const [行0, 落点, 全投入] = await Promise.all([
    读项目("渠道").project.findMany({
      where: 渠道项目条件(渠道ids, 起算),
      select: {
        id: true, signDate: true, createdAt: true, creatorId: true, ownerId: true, pooledAt: true, members: { where: { inviteStatus: "JOINED" }, select: { userId: true } }, importBatch: true, importTodo: true,
        channelId: true, phase: true, result: true, amount: true, currency: true, contractAmount: true, contractCurrency: true, amountPending: true, source: true, ...(结算开着() ? 结算金额列 : {}),
        customer: { select: { channelId: true } },
        entLeadVerify: { select: { verdict: true } },
        // 不在这里 orderBy：Prisma 6.16 父行过千时嵌套关系带 orderBy 会让查询引擎崩（record.rs「no entry found for key」），取回来再排
        logs: { where: { kind: "node" }, select: { fromPhase: true, toPhase: true, at: true } },
      },
    }),
    // 在公海的那几条：只数公海页「渠道名单」里看得到的，点「另 M 条在公海」落地条数 = M
    名单落点(渠道ids, 看的人, 起算),
    // kind：消耗 / 充值。能力注册表 src/lib/capability.ts 由 L3 交，交之前新入口认企业版()；阶段 1 不在这里改口径（没标种类当消耗，和加列前同一个数）
    prisma.entChannelInvest.findMany({ where: { channelId: { in: 渠道ids } }, select: { channelId: true, amount: true, currency: true, date: true, kind: true } }),
  ]);
  const 截 = 投入起算?.date.gte;
  const 投入们 = 截 ? 全投入.filter((x) => x.date >= 截) : 全投入;
  const 起算前投入 = 截 ? 全投入.filter((x) => x.date < 截) : [];
  // 多合同开着：订单取合同合计，别的币种各进各的累计成交（金额第二刀 G；关着原样、不多一句查询）
  const 行 = await 换合同合计(行0);
  for (const p of 行) p.logs.sort((a, b) => a.at.getTime() - b.at.getTime());
  // E-1266：市场管理 / 渠道运营看的人：公海里的、下级建别人负责的项目，金额、合同金额清零（单数照算）；销售管理等不变，两张图共用这一份
  // 金额清成 0 的那些记下来：要分清「遮了」和「真是 0」的地方用（T-1477 创建人成交表）
  const 遮了 = new Set<string>();
  if (看的人) {
    const org = await 权限组织();
    if (金额遮角色(org, 看的人.id)) for (const p of 行) if (项目金额遮(看的人, org, { ownerId: p.ownerId, creatorId: p.creatorId, pooledAt: p.pooledAt, 已加入: p.members.map((m) => m.userId) })) { 遮了.add(p.id); Object.assign(p, 清订单展示钱, { 别币: [] }); }
  }
  // 待认领（E-564）不进统计，单列个数：只有补建批次 / 标了待认领的行才再查一趟（待认领的ids，已含「还在走」限定），大多数渠道不多查；点进去才对得上列表上带小标的那几个
  // IN 一段不超过 400 个（SQLite 变量上限 999）：补建批次的行可能上千
  const 待认领们 = new Set<string>();
  const 候 = 行.filter((p) => p.importBatch === 补建批次 || p.importTodo);
  for (let i = 0; i < 候.length; i += 400) for (const id of await 待认领的ids(候.slice(i, i + 400))) 待认领们.add(id);
  // 市场判定（E-951）：开关关着 = 空表（列表和看板都不带市场判，界面不变）；开着 = 起算后最近一次的判定，起算之前没有判定行、不进分母。
  // 列表和看板共用这一份：同一批项目（已删、被并掉的不在 行 里，判定行不挪、也就不进分子分母，同 SQL 有效率）
  const 判开 = await 市场判定开着();
  const 判们: Map<string, "合格" | "不合格"> = 判开 ? await 读市场判定们(行.filter((p) => !待认领们.has(p.id)).map((p) => p.id)) : new Map();
  return { 行, 落点, 投入们, 起算前有投入: new Set(起算前投入.map((x) => x.channelId)), 待认领们, 遮了, 判开, 判们 };
}

function 统计项目们({ 行, 落点, 待认领们, 判开, 判们 }: 渠道底): 统计用项目[] {
  const 开 = 结算开着();
  return 行.map((p) => ({
    ...(p.别币?.length && 订单展示金额含来源(p, 开).来源 === "合同" ? { 别币: p.别币 } : {}),
    channelId: 项目算哪个渠道(p.channelId, p.customer.channelId), phase: p.phase, result: p.result, amount: 合计金额(p, 开).数, currency: 合计金额(p, 开).币种, ...(待核算数(p, 开) ? { amountPending: true } : {}), createdAt: p.createdAt,
    ...(是补建(p) ? { 补建: true } : {}),
    ...(待认领们.has(p.id) ? { 待认领: true } : {}),
    // 线索验证的判定：有效线索 只认「有效线索」（同看板，channel-stats.ts 是有效线索）
    判定: p.entLeadVerify?.verdict ?? null,
    ...(判开 ? { 市场判: 判们.get(p.id) ?? null } : {}),
    // 没有建项目那条日志的（很老的数据）当从线索起
    起步阶段: p.logs.find((l) => l.fromPhase === null)?.toPhase ?? "线索",
    到过阶段们: p.logs.map((l) => l.toPhase),
    节点们: p.logs.map((l) => ({ toPhase: l.toPhase, at: l.at })),
    signDate: p.signDate ?? null,
    ...(落点 ? { 在列表: 落点.列表里.has(p.id), 在公海: 落点.公海里.has(p.id) } : {}),
  }));
}

/** 渠道有投入、但都在起算日之前：产出比说明写「起始时间之后还没有投入」，不写「还没录投入」（没设起算日时集合为空，原样） */
function 改起算说明(统: Record<string, 渠道统计>, 起算前: ReadonlySet<string>): void {
  for (const [id, s] of Object.entries(统)) if (起算前.has(id) && s.产出比说明 === "还没录投入") s.产出比说明 = "起始时间之后还没有投入";
}

/** 项目、投入各一趟（不按渠道一条条查）；投入带日期，按时间段算时用。底：渠道页已取好的那一份（取渠道底），给了就不再读库 */
async function 取底(渠道们: 统计用渠道[], 看的人?: { id: string }, 底?: Promise<渠道底>) {
  const d = await (底 ?? 取渠道底(渠道们.map((c) => c.id), 看的人));
  return [统计项目们(d), d.投入们, d.起算前有投入] as const;
}

/** 看的人：给了（渠道页传当前登录的人）才算 渠道统计.名单；单测、别处不给就和原来一样 */
export const 读渠道统计 = (...a: Parameters<typeof 读渠道统计内>): ReturnType<typeof 读渠道统计内> => 统计按未收窄范围算(() => 读渠道统计内(...a));
async function 读渠道统计内(渠道们: 统计用渠道[], 今天: Date = new Date(), 看的人?: { id: string }): Promise<Record<string, 渠道统计>> {
  const [项目们, 投入们, 起算前] = await 取底(渠道们, 看的人);
  const 统 = 算渠道统计(渠道们, 项目们, 投入们, 今天, 字典of(有规矩("渠道")));
  改起算说明(统, 起算前);
  return 统;
}

/**
 * 渠道列表统计跟看板时间段（2D）：同一趟取数，按 本月 / 本季 / 全部（带了区间再加 自定义）各算一份，口径见 channel-dash.ts 算分期统计。
 * 全部 = 读渠道统计 的结果；区间 = 地址栏「自定义」那一段（日期段界() 算好的），同看板
 */
export const 读渠道分期统计 = (...a: Parameters<typeof 读渠道分期统计内>): ReturnType<typeof 读渠道分期统计内> => 统计按未收窄范围算(() => 读渠道分期统计内(...a));
async function 读渠道分期统计内(渠道们: 统计用渠道[], 今天: Date = new Date(), 区间?: 看板区间 | null, 看的人?: { id: string }, 底?: Promise<渠道底>): Promise<分期统计> {
  const [项目们, 投入们, 起算前] = await 取底(渠道们, 看的人, 底);
  const 统 = 算分期统计(渠道们, 项目们, 投入们, 今天, 字典of(有规矩("渠道")), 区间);
  for (const 档 of Object.values(统)) if (档) 改起算说明(档, 起算前);
  return 统;
}

/**
 * 每个渠道名下的客户数（渠道页「删除」项变灰用）：数全部客户（不按「按组织看客户」限定），来源和归属是同一个渠道的只算一位。
 * 旧写法把来源 / 归属不为空的客户逐行读出来在内存里数（4 万行转对象）；现在交给库按（来源，归属）分组数，只回几十行
 */
export async function 读客户数们(限定: { deletedAt?: { not: null } } = {}): Promise<Map<string, number>> {
  const 组们 = await 看全部(() => 读客户("渠道").customer.groupBy({
    by: ["channelId", "attributionChannelId"],
    where: { ...限定, OR: [{ channelId: { not: null } }, { attributionChannelId: { not: null } }] },
    _count: { _all: true },
  }));
  const 数 = new Map<string, number>();
  for (const g of 组们) {
    // 来源和归属是同一个渠道的只算一位（deleteChannel 那条 OR 也是按人数）
    for (const id of new Set([g.channelId, g.attributionChannelId])) if (id) 数.set(id, (数.get(id) ?? 0) + g._count._all);
  }
  return 数;
}

/** 回收站里的客户、项目各占着哪些渠道（删除项变灰用，口径同 deleteChannel，T-1623） */
export async function 读回收站用量(): Promise<{ 客户: Map<string, number>; 项目: Map<string, number> }> {
  const [客户, 项目] = await 看已删(() => Promise.all([
    读客户数们({ deletedAt: { not: null } }),
    看全部(() => 读项目("渠道").project.groupBy({ by: ["channelId"], where: { deletedAt: { not: null }, channelId: { not: null } }, _count: { _all: true } })),
  ]));
  return { 客户, 项目: new Map(项目.map((x) => [x.channelId!, x._count._all])) };
}
