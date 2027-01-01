/**
 * 问数据的取数：把受限的 QuerySpec 变成 Prisma 查询并聚合。
 * 报表页的「问数据」和首页的 agent 工具共用。模型永远碰不到数据库，
 * 能查什么在 report-query.ts 里白纸黑字。
 */
import { 最远阶段 } from "@/lib/project-core/stage-reach";
import { 展开金额遮 } from "@/lib/project/amount-mask";
import type { Prisma } from "@/generated/prisma";
import { prisma, defaultClient } from "@/lib/prisma";
import { 可以照数的人, 签约默认圈, 其中看不到的, 已转行键, 已转行名 } from "@/lib/project/sign-stats-db";
import { 签约归属人 } from "@/lib/contract-owner";
import { 成员表有效沟通 } from "@/lib/enterprise/meaningless-dup";
import { 带币种, 签约币种, 签约金额 } from "@/lib/money-db";
import { dayjs } from "@/lib/utils";
import { FOLLOW_TYPE_MAP } from "@/lib/constants";
import { sumRows, rateRows, bucketMonth, 备注签订日期, type QuerySpec, type ResultRow, type GroupBy } from "@/lib/report-query";
import type { BusinessConfig } from "@/lib/business-config";
import { statusLabel } from "@/lib/business-config";
import { 企业版只用项目 } from "@/lib/enterprise/project-only";
import { 项目算哪个渠道 } from "@/lib/enterprise/channel-name";
import { 渠道不进分组统计 } from "@/lib/enterprise/channel-main-core";
import { 不算补建, 留痕不算历史分析, 并条件 } from "@/lib/project-core/system-created";
import { 合计金额, 合计金额列of, 计入别币, 待核算数, type 带别币金额, type 带金额的项目 } from "@/lib/project/order-amount";
import { 结算开着 } from "@/lib/project-core/settle-switch";
import { 换合同合计 } from "@/lib/project/contracts-db";
import { beijingDay } from "@/lib/business-clock";
import { 还在订单, 按签约日落, 老订单当留痕 } from "@/lib/project/sign-date";
import { 订单落段, 老订单落段 } from "@/lib/project-core/sign-date";
import { 统计起算条件, 统计起算客户条件, 统计起算沟通条件 } from "@/lib/enterprise/stats-start";
import { 签约记着是 } from "@/lib/project-core/sign-owner";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";

/** 签约单数 / 金额的组成明细（E-1302/E-1303）：企业版按项目取数时顺手填，给「这个数怎么来的」用 */
export type 签约组成笔 = {
  projectId: string; 项目名: string; customerId: string; ownerId: string; pooledAt: Date | null;
  进订单日: string; /** 填了签约日期 = 它（北京日），没填 = null（那时「进订单日」就是第一次进订单那天） */ 签约日期: string | null; /** 不给钱的（只因创建人看得到）为 null */ 金额: number | null; 币种: string | null; /** 多份合同里别的币种（金额 / 币种 是主币种那份）；没有不给 */ 别币?: { 币种: string; 数: number }[];
  预计成交: string | null; 签订日期: string | null; /** 金额待核（T-0955）：只有金额指标、给钱的才标 */ 待核?: true;
  /** 签约负责人（T-1487），没记的为 null */ 签约负责人: string | null; /** 签约算看的人这边、单笔金额不给，合计里算了 */ 只进合计?: true;
};
export type 签约组成 = {
  /** 填了 = 走的是企业版按项目口径 */
  按项目?: true;
  金额口径?: "预计成交金额" | "结算优先";
  /** 这个数里的笔数（金额指标已扣掉不计金额的） */
  总笔数: number;
  /** 金额指标：进了订单但金额不计的笔数（异常状态、创建人只读），不在组成里 */
  不计金额笔数: number;
  /** 金额指标：其中因金额被遮（只因创建人看得到、公海里的、下级建别人负责的）没算进合计的笔数，不含异常状态；回答要写「另有 N 项您看不到，没算进来」 */
  金额被遮笔数?: number;
  /** 组成里订单备注没登记签订日期的笔数 */
  没登记签订日期: number;
  /** 188：组成里项目上还没填「签约日期」、按第一次进订单那天算的笔数（笔们里 签约日期 为 null 的） */
  没填签约日期?: number;
  /** 总笔数里已转给同事、看的人看不到的单：只进笔数和合计，不在笔们里（T-1487） */
  看不到的单数?: number;
  /** 带了客户筛选时没算进来的这种单数 */
  没算的已转单数?: number;
  /** 沟通条数：总数里客户已转给同事、看的人看不到的笔数；带着客户筛选时不算进来，另记（T-1507） */
  看不到的沟通数?: number;
  没算的已转沟通数?: number;
  笔们: 签约组成笔[];
};

export function dateWhere(field: string, spec: QuerySpec) {
  const cond: Record<string, Date> = {};
  if (spec.from) cond.gte = dayjs(spec.from).startOf("day").toDate();
  const now = new Date();
  cond.lte = spec.to ? new Date(Math.min(dayjs(spec.to).endOf("day").valueOf(), now.getTime())) : now;
  return Object.keys(cond).length ? { [field]: cond } : {};
}

/** 按渠道 / 线索来源分组时，历史渠道（E-1186）的行不出现；不按渠道分组、按月 / 销售等的总数照常含它们 */
function 按渠道分组时去历史<T>(groupBy: GroupBy | null, 行们: T[], 渠道: (x: T) => { main?: { category: string | null } | null } | null | undefined): T[] {
  return groupBy === "channel" || groupBy === "source" ? 行们.filter((x) => !渠道不进分组统计(渠道(x))) : 行们;
}

/** 归组 key/label。key 用 id（姓名可重复，按名归组会把两个人加进同一行） */
function keyOf(groupBy: GroupBy | null, when: Date, dims: Record<string, { id: string; label: string } | string | null>) {
  if (groupBy === "month") {
    const m = bucketMonth(when);
    return { key: m, label: m };
  }
  const d = groupBy ? dims[groupBy] : null;
  if (groupBy && (d == null || d === "")) return { key: "__none__", label: "未填/未分配" };
  if (typeof d === "string") return { key: d, label: d };
  if (d) return { key: d.id, label: d.label };
  return { key: "__all__", label: "全部" };
}

export async function runQuery(spec: QuerySpec, b: BusinessConfig, customerWhere?: Prisma.CustomerWhereInput, 金额不算的项目?: ReadonlySet<string>, 组成?: 签约组成, 带键?: boolean, 项目挡?: Prisma.ProjectWhereInput, 沟通挡?: Prisma.FollowUpWhereInput): Promise<ResultRow[]> {
  const byMonth = spec.groupBy === "month";
  // 数据核算起始时间（228，E-1372）：设了以后问数 / 报表一样按它截（项目、客户都按建档日）；没设 = 不加任何条件、逐字不变。
  // 客户、签约、沟通走「客户建档日」（客户表也有 createdAt，同一个条件对象），项目那条路在 企业版按项目 里按项目建档日截
  const 起算 = await 统计起算条件();
  const 客户起算 = await 统计起算客户条件();
  const 原客户筛 = customerWhere;
  if (客户起算) customerWhere = customerWhere ? { AND: [customerWhere, 客户起算] } : 客户起算;

  // 企业版只用项目：老的线索表、合同表没有数据（10-26「线索、商机、订单都是项目的阶段」），线索、签约改按项目数（审核 11-18 统计 P1-2）
  if ((spec.metric === "leads_count" || spec.metric === "lead_conversion" || spec.metric === "contract_amount" || spec.metric === "contract_count") && (await 企业版只用项目())) {
    return 企业版按项目(spec, 原客户筛, 金额不算的项目, 组成, 项目挡 ? (起算 ? { AND: [起算, 项目挡] } : 项目挡) : 起算, 带键); // 项目挡：T-0718 按组织看客户关着时交接走的项目（问数传入），和起算条件一起并进每条项目查询
  }

  if (spec.metric === "leads_count" || spec.metric === "lead_conversion") {
    const leads = await prisma.lead.findMany({
      where: dateWhere("createdAt", spec),
      select: { createdAt: true, source: true, status: true, owner: { select: { id: true, name: true } } },
    });
    const shaped = leads.map((l) => ({
      ...keyOf(spec.groupBy, l.createdAt, { source: l.source, sales: l.owner ? { id: l.owner.id, label: l.owner.name } : null }),
      converted: l.status === "已转化" ? 1 : 0,
    }));
    if (spec.metric === "leads_count") return sumRows(shaped.map((s) => ({ key: s.key, label: s.label, value: 1 })), { byMonth });
    return rateRows(shaped.map((s) => ({ key: s.key, label: s.label, created: 1, converted: s.converted })), { byMonth });
  }

  if (spec.metric === "customers_count") {
    const customers = await prisma.customer.findMany({
      where: { AND: [dateWhere("createdAt", spec), ...(customerWhere ? [customerWhere] : [])] },
      select: { createdAt: true, grade: true, followStatus: true, decisionStatus: true, salesOwner: { select: { id: true, name: true } }, channel: { select: { id: true, name: true, main: { select: { category: true } } } } },
    });
    return sumRows(
      按渠道分组时去历史(spec.groupBy, customers, (c) => c.channel).map((c) => ({
        ...keyOf(spec.groupBy, c.createdAt, {
          sales: { id: c.salesOwner.id, label: c.salesOwner.name },
          channel: c.channel ? { id: c.channel.id, label: c.channel.name } : null,
          grade: c.grade,
          followStatus: statusLabel(b, c.followStatus),
          decisionStatus: statusLabel(b, c.decisionStatus),
        }),
        value: 1,
      })),
      { byMonth },
    );
  }

  if (spec.metric === "contract_amount" || spec.metric === "contract_count") {
    const contracts = await prisma.contract.findMany({
      where: { ...dateWhere("signedAt", spec), ...(customerWhere ? { customer: { is: customerWhere } } : {}) },
      select: {
        amount: true, signedAt: true,
        ...带币种.签约,
        owner: { select: { salesOwnerId: true, channelOwnerId: true } },
        customer: { select: { salesOwner: { select: { id: true, name: true, email: true } }, channel: { select: { id: true, name: true, main: { select: { category: true } } } } } },
      },
    });
    // 按销售拆时算在签约那一刻的负责人头上，和数据页同一份规则（排查 B2，lib/contract-owner.ts）
    const 归属 = await 签约归属人(contracts);
    // 金额按币种分行（不换汇）：同一个人签了美元也签了人民币，就是两行。只有一种币时行名不加后缀
    const 金额 = spec.metric === "contract_amount";
    const 多币 = 金额 && new Set(contracts.map(签约币种)).size > 1;
    return sumRows(
      按渠道分组时去历史(spec.groupBy, contracts, (c) => c.customer.channel).map((c) => {
        const 销售 = 归属.销售(c);
        const k = keyOf(spec.groupBy, c.signedAt, {
          sales: 销售 ? { id: 销售.id, label: 销售.name } : null,
          channel: c.customer.channel ? { id: c.customer.channel.id, label: c.customer.channel.name } : null,
        });
        if (!金额) return { ...k, value: 1 };
        const 币 = 签约币种(c);
        return { key: `${k.key}|${币}`, label: 多币 ? `${k.label}（${币}）` : k.label, value: 签约金额(c), currency: 币 };
      }),
      { byMonth, withKey: 带键 },
    );
  }

  // 274-1：沟通条数的起算和全系统一份（统计起算沟通条件：挂项目按项目建档日、没挂按客户建档日），客户筛只带客户页原筛选
  const 沟通起算 = await 统计起算沟通条件();
  // 沟通条数默认只算有效沟通（P-沟通-16；同数据页那一份：任务提醒、同号再次录入的留痕也不算；无效的另有统计）
  const 沟通们 = [成员表有效沟通, dateWhere("occurredAt", spec), ...(沟通起算 ? [沟通起算] : []), ...(沟通挡 ? [沟通挡] : [])] satisfies Prisma.FollowUpWhereInput[];
  const 沟通选 = { id: true, occurredAt: true, type: true, owner: { select: { id: true, name: true } } } as const;
  const 见的 = await prisma.followUp.findMany({ where: { AND: [...沟通们, ...(原客户筛 ? [{ customer: { is: 原客户筛 } }] : [])] }, select: 沟通选 });
  // T-1507：本人和下级记的、客户已转给同事看不到的照数（同数据页，在 看全部 里数）；别线公海的照旧由 沟通挡 挡掉
  const 照数 = await 可以照数的人(spec.ownerIds);
  let 藏着: typeof 见的 = [];
  if (照数.length) {
    const 看得到的 = new Set((原客户筛 ? await prisma.followUp.findMany({ where: { AND: 沟通们 }, select: { id: true } }) : 见的).map((f) => f.id));
    const 全 = await 看全部(() => 分段查(照数, (段) => prisma.followUp.findMany({ where: { AND: [...沟通们, { ownerId: { in: 段 } }] }, select: 沟通选 })));
    藏着 = 全.filter((f) => !看得到的.has(f.id));
  }
  if (组成 && 藏着.length) 组成[原客户筛 ? "没算的已转沟通数" : "看不到的沟通数"] = 藏着.length;
  const followUps = 原客户筛 ? 见的 : [...见的, ...藏着];
  return sumRows(
    followUps.map((f) => ({
      ...keyOf(spec.groupBy, f.occurredAt, { sales: { id: f.owner.id, label: f.owner.name }, type: FOLLOW_TYPE_MAP[f.type]?.label ?? f.type }),
      value: 1,
    })),
    { byMonth },
  );
}

/** 项目起步阶段 = 建项目那条节点日志的 toPhase（最早一条）；没有日志的老项目当从线索起。P2-L4d-r1 从 企业版按项目 抽出，行为不变 */
export function 项目起步阶段(logs: readonly { toPhase: string; at: Date }[]): string {
  return [...logs].sort((a, b) => a.at.getTime() - b.at.getTime())[0]?.toPhase ?? "线索";
}

/** 线索转化：到过商机 / 订单就算，后来退回线索也算，和数据页按负责人、渠道页两处的转化率同一条 */
export function 线索已转(p: { phase: string; 到过阶段们?: string[] }): boolean {
  return 最远阶段(p) >= 1;
}

/** 一个项目只数一次，按输入顺序留第一次出现的（输入已按时间从早到晚） */
export function 每项目取第一次<T>(行们: readonly T[], idOf: (x: T) => string): T[] {
  const 数过 = new Set<string>();
  return 行们.filter((l) => !数过.has(idOf(l)) && !!数过.add(idOf(l)));
}

/**
 * 企业版只用项目时，线索、签约四个指标按项目数（审核 11-18 统计 P1-2）。口径跟数据页（overview/project-stats.ts）、首页卡走：
 *   新增线索（leads_count）：这一段新建、从「线索」阶段起步的项目（建项目那条节点日志的 toPhase；没有日志的老项目当从线索起）。
 *     补建的、历史分析回填的不算（不算补建，同数据页「新建」）
 *   线索转化率（lead_conversion）：上面那批里到过商机 / 订单的，退回线索也算（同数据页按负责人的转化率、渠道页线索→商机）
 *   签约单数 / 金额（contract_count / contract_amount）：这一段里从商机进订单的项目（ProjectNodeLog 商机 → 订单，
 *     同数据页「转订单」、首页「本月赢单」），一个项目只数一次、按第一次进订单的时间落段；金额取项目金额，按币种分行不换汇。
 *     历史分析回填的项目、回填留痕人写的留痕都不算（留痕不算历史分析，同数据页）
 * 按销售：线索看项目现在的负责人，签约看签约那天的负责人（T-1487，没记的老单用现在的）；没人负责、在公海的记「未填/未分配」。
 * 本人和下级签的单转走后看不到了，单数和合计照算，不进组成明细。按渠道 / 线索来源 = 项目来源，没填的退回客户来源（渠道统计同一条）。
 * customerWhere（客户页带过来的筛选）按项目的客户筛
 */
async function 企业版按项目(spec: QuerySpec, customerWhere?: Prisma.CustomerWhereInput, 金额不算的项目?: ReadonlySet<string>, 组成?: 签约组成, 项目起算?: Prisma.ProjectWhereInput, 带键?: boolean): Promise<ResultRow[]> {
  const byMonth = spec.groupBy === "month";
  // 金额第一刀（1212A-67B，E-1250 Q4）：业绩报表 / 首页 AI 的签约金额开着「财务管理」才换成看板同一取法（结算 → 合同 → 预计）；期间（进订单那天）口径不改，关着一字不变
  const 开 = 结算开着();
  const 客户筛 = customerWhere ? { customer: { is: customerWhere } } : undefined;
  const 项目选 = {
    id: true, name: true, customerId: true, remark: true, expectedDealAt: true, signDate: true, ownerId: true, signOwnerId: true, pooledAt: true, phase: true, result: true, amount: true, currency: true, amountPending: true,
    ...(开 ? { ...合计金额列of(true) } : {}),
    channel: { select: { id: true, name: true, main: { select: { category: true } } } },
    customer: { select: { channel: { select: { id: true, name: true, main: { select: { category: true } } } } } },
  } as const;
  type 渠道行 = { id: string; name: string; main?: { category: string | null } | null };
  type 项目行 = { ownerId: string; pooledAt: Date | null; channel: 渠道行 | null; customer: { channel: 渠道行 | null } };
  /** 项目算到的那个渠道（项目来源优先，退回客户来源，同渠道统计） */
  const 项目渠道 = (p: 项目行) => { const chId = 项目算哪个渠道(p.channel?.id, p.customer.channel?.id); return chId ? (p.channel?.id === chId ? p.channel : p.customer.channel) : null; };
  const 名们 = async (ids: string[]) =>
    new Map((await prisma.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const 维度 = (p: 项目行, 名: Map<string, string>) => {
    const ch = 项目渠道(p);
    const 渠道 = ch ? { id: ch.id, label: ch.name } : null;
    return { sales: p.pooledAt ? null : { id: p.ownerId, label: 名.get(p.ownerId) ?? "已不在的成员" }, channel: 渠道, source: 渠道 };
  };

  if (spec.metric === "leads_count" || spec.metric === "lead_conversion") {
    const 们 = await prisma.project.findMany({
      where: 并条件(dateWhere("createdAt", spec), 不算补建, 客户筛, 项目起算),
      select: { ...项目选, createdAt: true, logs: { where: { kind: "node" }, select: { fromPhase: true, toPhase: true, at: true } } },
    });
    // 建项目那条日志的 toPhase = 起步阶段（channel-stats-db.ts 同一条）；没有的当从线索起
    const 线索们 = 按渠道分组时去历史(spec.groupBy, 们.filter((p) => 项目起步阶段(p.logs.filter((l) => l.fromPhase === null)) === "线索"), 项目渠道);
    const 名 = await 名们(线索们.map((p) => p.ownerId));
    const shaped = 线索们.map((p) => ({
      ...keyOf(spec.groupBy, p.createdAt, 维度(p, 名)),
      converted: 线索已转({ phase: p.phase, 到过阶段们: p.logs.map((l) => l.toPhase) }) ? 1 : 0,
    }));
    if (spec.metric === "leads_count") return sumRows(shaped.map((s) => ({ key: s.key, label: s.label, value: 1 })), { byMonth });
    return rateRows(shaped.map((s) => ({ key: s.key, label: s.label, created: 1, converted: s.converted })), { byMonth });
  }

  /** 签约算谁的：记了签约负责人用它（进了公海也算），没记的用现在的负责人、在公海的不算谁的 */
  const 签约人 = (p: { signOwnerId: string | null; ownerId: string; pooledAt: Date | null }) => p.signOwnerId ?? (p.pooledAt ? null : p.ownerId);
  // 188：这一单算哪天 = 签约日期，没填 = 第一次进订单那天（lib/project/sign-date.ts 唯一出口）；有签约日期的按它落段、其余照旧按留痕时刻
  const 落段 = dateWhere("at", spec).at;
  const 取变 = async (库: typeof prisma, 只要: Prisma.ProjectWhereInput | undefined) => {
  const 留痕们 = (await 库.projectNodeLog.findMany({
    where: {
      kind: "node", fromPhase: "商机", toPhase: "订单", AND: [落段 ? 订单落段(落段) : 还在订单],
      userId: 留痕不算历史分析.userId,
      project: 并条件(留痕不算历史分析.project, 只要),
    },
    select: { at: true, project: { select: 项目选 } },
    orderBy: { at: "asc" },
  })).map(按签约日落);
  // 193：老订单（现在在订单、没有商机→订单留痕、填了签约日期）补了日期也算，落在签约日期那天；一个项目只数一次（它没有留痕，不会重复）
  const 老 = await 库.project.findMany({ where: 并条件(老订单落段(落段 ?? {}), 只要), select: 项目选 });
  return [...留痕们, ...老.map((p) => ({ at: 老订单当留痕(p).at, project: p }))];
  };
  const 见的 = await 取变(prisma, 并条件(客户筛, 项目起算));
  // T-1487：本人和下级签的、已转给同事看不到的单照数。范围只认 可以照数的人，问别人的不补
  const 照数 = new Set(await 可以照数的人(spec.ownerIds));
  const 候选 = 照数.size ? await 取变(defaultClient, 并条件({ ...签约记着是([...照数]), deletedAt: null }, (await 统计起算条件()) ?? undefined)) : [];
  const 藏着 = 候选.length ? await 其中看不到的(候选.map((l) => l.project.id), 项目起算) : new Set<string>();
  // 带着客户筛选时认不出它合不合筛选条件，不补，只报有几单
  if (组成 && customerWhere && 藏着.size) 组成.没算的已转单数 = 藏着.size;
  const 变 = [...见的, ...(customerWhere ? [] : 候选.filter((l) => 藏着.has(l.project.id)))].sort((a, b) => a.at.getTime() - b.at.getTime());
  // 一个项目只数一次，按这一段里第一次进订单落（同数据页 转订单）
  // 金额不算的项目（E-846：只因创建人看得到的，钱不给）：签约金额把这批排除；签约单数照算
  // 现在结局是「异常状态」的项目（纠纷取消 / 项目停滞 / 作废）签约金额也不算（M-状态-04，同 project-stats.ts / channel-stats.ts 的 result !== "异常状态"）；
  // 签约单数照旧（记录进过订单就数一次），改回进程后金额照算
  const 金额遮们 = 金额不算的项目 ? await 展开金额遮(金额不算的项目, 变.map((l) => l.project.id)) : 金额不算的项目; // E-1266：名单里的「全公海」记号展开成这批里在公海的
  const 归谁 = spec.ownerIds ? new Set(spec.ownerIds) : null; // 指定了负责人：总数、组成、拆分都只算他名下的（公海里的不算他的）
  // 没点名是谁：现在归这一圈、签约记着别人的（接手来的单）不算这一圈签的，和数据页同一个数；按渠道 / 来源看和带着客户筛选的照旧全数
  const 默认圈 = 归谁 || customerWhere || spec.groupBy === "channel" || spec.groupBy === "source" ? null : await 签约默认圈();
  const 接手来的 = (p: { signOwnerId: string | null; ownerId: string }) => !!默认圈 && !!p.signOwnerId && 默认圈.has(p.ownerId) && !默认圈.has(p.signOwnerId);
  const 全单们 = 按渠道分组时去历史(spec.groupBy, 每项目取第一次(变, (l) => l.project.id), (l) => 项目渠道(l.project)).filter((l) => !接手来的(l.project)).filter((l) => !归谁 || 归谁.has(签约人(l.project) ?? ""));
  // 签约算本人或下级的，单笔不给看金额也计进合计
  const 不计钱 = (p: { id: string; signOwnerId: string | null }) => !!金额遮们?.has(p.id) && !(p.signOwnerId && 照数.has(p.signOwnerId));
  const 单们 = 全单们.filter((l) => !(spec.metric === "contract_amount" && (不计钱(l.project) || l.project.result === "异常状态")));
  const 名 = await 名们(单们.flatMap((l) => 签约人(l.project) ?? []));
  const 签约维度 = (p: (typeof 单们)[number]["project"]) => {
    const 人 = 签约人(p), 拆 = 藏着.has(p.id) ? { id: 已转行键, label: 已转行名 } : 维度(p, 名).channel;
    return { sales: 人 ? { id: 人, label: 名.get(人) ?? "已不在的成员" } : null, channel: 拆, source: 拆 };
  };
  const 金额 = spec.metric === "contract_amount";
  // T-1034：多合同开着，合同金额取生效合同的合计（一句，不逐行），别的币种各进各的；关着原样、不查库
  const 换过 = new Map(金额 && 开 ? (await Promise.all([false, true].map((藏) => 换合同合计(单们.filter((l) => 藏着.has(l.project.id) === 藏).map((l) => l.project as unknown as 带金额的项目 & { id: string }), 藏 ? defaultClient : prisma)))).flat().map((p) => [p.id, p as 带别币金额] as const) : []);
  const 钱行of = (p: (typeof 单们)[number]["project"]) => 换过.get(p.id) ?? (p as unknown as 带别币金额);
  const 钱of = (p: (typeof 单们)[number]["project"]) => (开 ? 合计金额(钱行of(p), true) : { 数: p.amount, 币种: p.currency });
  const 别币of = (p: (typeof 单们)[number]["project"]) => (开 ? 计入别币(钱行of(p), true) : []);
  const 多币 = 金额 && new Set(单们.flatMap((l) => [钱of(l.project), ...别币of(l.project)].map((x) => x.币种))).size > 1;
  if (组成) {
    组成.按项目 = true;
    组成.金额口径 = 开 ? "结算优先" : "预计成交金额";
    组成.总笔数 = 单们.length;
    组成.不计金额笔数 = 全单们.length - 单们.length;
    组成.金额被遮笔数 = 金额 ? 全单们.filter((l) => 不计钱(l.project) && l.project.result !== "异常状态").length : 0;
    组成.看不到的单数 = 单们.filter((l) => 藏着.has(l.project.id)).length;
    组成.笔们 = 单们.filter((l) => !藏着.has(l.project.id)).map((l) => {
      const p = l.project;
      const 给钱 = 金额 && !金额遮们?.has(p.id);
      const 钱 = 给钱 ? 钱of(p) : null;
      return {
        projectId: p.id, 项目名: p.name, customerId: p.customerId, ownerId: p.ownerId, pooledAt: p.pooledAt, 签约负责人: p.signOwnerId, ...(金额 && !给钱 ? { 只进合计: true as const } : {}),
        进订单日: dayjs(l.at).format("YYYY-MM-DD"), 签约日期: p.signDate ? beijingDay(p.signDate) : null, 金额: 钱 ? 钱.数 : null, 币种: 钱 ? 钱.币种 : null, ...(给钱 && 别币of(p).length ? { 别币: 别币of(p) } : {}),
        预计成交: p.expectedDealAt ? dayjs(p.expectedDealAt).format("YYYY-MM-DD") : null, 签订日期: 备注签订日期(p.remark), ...(给钱 && 待核算数(p as unknown as 带金额的项目 & { amountPending?: boolean }, 开) ? { 待核: true as const } : {}),
      };
    });
    组成.没登记签订日期 = 组成.笔们.filter((x) => !x.签订日期).length;
    组成.没填签约日期 = 组成.笔们.filter((x) => !x.签约日期).length;
  }
  return sumRows(
    单们.flatMap((l) => {
      const k = keyOf(spec.groupBy, l.at, 签约维度(l.project));
      if (!金额) return [{ ...k, value: 1 }];
      return [钱of(l.project), ...别币of(l.project)].map(({ 数, 币种: 币 }) => ({ key: `${k.key}|${币}`, label: 多币 ? `${k.label}（${币}）` : k.label, value: 数, currency: 币 }));
    }),
    { byMonth, withKey: 带键 },
  );
}
